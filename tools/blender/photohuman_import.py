# Opens a file from "Save as 3D model" of Photohuman in Blender with better materials than the ordinary glTF import gives: light under the skin, wet eyes, clear glasses. If the file was saved with
# "Every hair, light and camera", every hair of the head comes as a curve, and the person stands in a scene of their own with the light, camera and colours of the app.
# Blender's own glTF import does shapes, bones and expressions; everything else comes from the data the app put into the file.
#
# As an add-on: Edit > Preferences > Add-ons > Install from Disk, then File > Import > Photohuman (.glb).
# From a terminal: blender -P photohuman_import.py -- person.glb [--save person.blend] [--render picture.png] [--samples 256]
#
# Written by NandaIda for Photohuman (pull request 24), adapted since. MIT License, https://github.com/super3/photohuman
bl_info = {"name": "Photohuman import", "author": "NandaIda, Photohuman", "version": (2, 0, 0), "blender": (4, 5, 0), "location": "File > Import > Photohuman (.glb)", "description": "People from Photohuman with better skin, eyes and glass, and with hair, light and camera", "category": "Import-Export"}

import json
import math
import os
import struct
import sys
import zlib

import bpy
import numpy as np
from bpy.props import BoolProperty, StringProperty
from mathutils import Matrix, Vector

LUMA = (.2126, .7152, .0722)
TO_BLENDER = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))  # glTF has y up


class Unreadable(ValueError):
    """What is wrong with a file, in words for whoever opens it."""


class File:
    def __init__(self, path):
        with open(path, "rb") as f:
            self.raw = f.read()
        try:
            magic, _, _, n, kind = struct.unpack_from("<5I", self.raw)
            if magic != 0x46546C67 or kind != 0x4E4F534A:
                raise Unreadable("This is not a .glb file")
            self.json = json.loads(self.raw[20:20 + n])
        except (struct.error, UnicodeDecodeError, json.JSONDecodeError):
            raise Unreadable("This is not a .glb file") from None
        self.start = 28 + n
        if self.json["asset"].get("generator") != "Photohuman":
            raise Unreadable("This .glb file does not come from Photohuman")
        extras = self.json["asset"].get("extras") or {}
        self.name = extras.get("title") or "Person"
        self.extra = extras.get("photohuman")  # only in files saved with "Every hair, light and camera"

    def view(self, i):
        v = self.json["bufferViews"][i]
        at = self.start + v.get("byteOffset", 0)
        return self.raw[at:at + v["byteLength"]]

def up(p):
    """Points or directions from y up to z up."""
    return np.stack([p[..., 0], -p[..., 2], p[..., 1]], -1)


def float_image(name, rgb):
    """rgb: rows from the bottom, linear light."""
    h, w = rgb.shape[:2]
    im = bpy.data.images.new(name, w, h, float_buffer=True, alpha=False, is_data=False)
    im.colorspace_settings.name = "Linear Rec.709"
    px = np.ones((h, w, 4), np.float32)
    px[..., :3] = rgb
    im.pixels.foreach_set(px.ravel())
    im.update()
    im.pack()
    return im


def rgbe(d, w, h):
    d = np.frombuffer(d, np.uint8, w * h * 4).reshape(h, w, 4).astype(np.float32)
    return (d[..., :3] + .5) * np.exp2(d[..., 3:] - 136) * (d[..., 3:] > 0)


# ---------------------------------------------------------------- materials
def put(node, name, value):
    if name in node.inputs:
        node.inputs[name].default_value = value


def principled(mat):
    return next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def scattering(mat, glow, amount):
    """Light that travels inside: glow in metres for red, green and blue."""
    b = principled(mat)
    b.subsurface_method = "RANDOM_WALK"
    most = max(max(glow), 1e-6)
    put(b, "Subsurface Radius", [max(r, 1e-6) / most for r in glow])
    put(b, "Subsurface Scale", most)
    put(b, "Subsurface Weight", amount)


def glass(mat, colour, ior, thin):
    t = mat.node_tree
    t.nodes.clear()
    out = t.nodes.new("ShaderNodeOutputMaterial")
    if not thin:
        g = t.nodes.new("ShaderNodeBsdfGlass")
        most = max(max(colour[:3]), 1e-4)
        put(g, "Color", [(x / most) ** .3 for x in colour[:3]] + [1])  # light crosses the surface at least twice
        put(g, "Roughness", 0)
        put(g, "IOR", ior)
        t.links.new(g.outputs[0], out.inputs[0])
        return
    mix, clear, shine, fresnel = (t.nodes.new(n) for n in ("ShaderNodeMixShader", "ShaderNodeBsdfTransparent", "ShaderNodeBsdfGlossy", "ShaderNodeFresnel"))
    put(clear, "Color", [math.sqrt(x) for x in colour[:3]] + [1])  # front and back
    put(shine, "Roughness", .02)
    put(fresnel, "IOR", ior)
    side, front = t.nodes.new("ShaderNodeNewGeometry"), t.nodes.new("ShaderNodeMath")
    front.operation, front.use_clamp = "SUBTRACT", True  # the back of a lens would reflect like the inside of solid glass
    t.links.new(fresnel.outputs[0], front.inputs[0])
    t.links.new(side.outputs["Backfacing"], front.inputs[1])
    t.links.new(front.outputs[0], mix.inputs[0])
    t.links.new(clear.outputs[0], mix.inputs[1])
    t.links.new(shine.outputs[0], mix.inputs[2])
    t.links.new(mix.outputs[0], out.inputs[0])


def dress(mats):
    for m in mats:
        kind = m.get("photohuman")
        if not kind or not m.node_tree or kind in ("hair", "solid"):
            continue
        b = principled(m)
        if kind in ("lens", "clear", "stone"):
            c = list(b.inputs["Base Color"].default_value)
            glass(m, [1, 1, 1, 1] if kind == "stone" else c, 2.417 if kind == "stone" else 1.5, kind == "lens")
            continue
        put(b, "IOR", {"skin": 1.4, "eye": 1.376, "mouth": 1.45}.get(kind, 1.5))
        if kind == "skin":
            scattering(m, list(m.get("glow") or (.0011, .00046, .00023)), 1)
        elif kind == "mouth":
            scattering(m, (.0011, .00046, .00023), .5)
        elif kind == "eye":
            put(b, "Specular IOR Level", 0)
            put(b, "Coat Weight", 1)
            put(b, "Coat Roughness", .03)
            put(b, "Coat IOR", 1.376)
        elif kind == "cloth":
            put(b, "Specular IOR Level", .3)


# ---------------------------------------------------------------- hair
def hair_material():
    m = bpy.data.materials.new("Hair strands")
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    out, cycles, eevee, both = (t.nodes.new(n) for n in ("ShaderNodeOutputMaterial", "ShaderNodeBsdfHairPrincipled", "ShaderNodeOutputMaterial", "ShaderNodeBsdfPrincipled"))
    out.target, eevee.target = "CYCLES", "EEVEE"
    colour = t.nodes.new("ShaderNodeAttribute")
    colour.attribute_name = "colour"
    cycles.parametrization = "COLOR"
    put(cycles, "Roughness", .3)
    put(cycles, "Radial Roughness", .3)
    put(cycles, "Random Roughness", 0)
    put(cycles, "IOR", 1.3)  # weaker reflections than a bare fibre: hairs shade each other
    put(both, "Roughness", .4)
    t.links.new(colour.outputs["Color"], cycles.inputs["Color"])
    t.links.new(colour.outputs["Color"], both.inputs["Base Color"])
    # as in the app, part of the light spreads evenly in the colour of the strand: that holds back the shine of dark hair and lights up white hair
    mix, soft = t.nodes.new("ShaderNodeMixShader"), t.nodes.new("ShaderNodeBsdfDiffuse")
    mix.inputs[0].default_value = .4
    t.links.new(colour.outputs["Color"], soft.inputs["Color"])
    t.links.new(cycles.outputs[0], mix.inputs[1])
    t.links.new(soft.outputs[0], mix.inputs[2])
    t.links.new(mix.outputs[0], out.inputs[0])
    t.links.new(both.outputs[0], eevee.inputs[0])
    return m


def hair(file, rig, where, strips):
    """Every hair of the head as a curve, in place of the strips that other programs show. Brows, lashes and beard stay strips: they follow the face."""
    L = file.extra.get("hair")
    if not L:
        return
    n, k = L["strands"], L["points"]
    if not 0 < n * k < 2e7:
        raise Unreadable("The hair in this file cannot be read")
    d = np.frombuffer(zlib.decompressobj().decompress(file.view(L["data"]), n * k * 10), np.uint8).reshape(10, n, k)  # x y z (low and high bytes), half width, red, green, blue
    p = np.empty((n, k, 3), np.float32)
    for i in range(3):  # kept as the change of the change from point to point; sums run over 16 bits as they did in the app
        v = (d[2 * i] | d[2 * i + 1].astype(np.uint16) << 8).view(np.int16)
        p[..., i] = v.cumsum(1, dtype=np.int16).cumsum(1, dtype=np.int16) * L["step"] + L["middle"][i]
    c = bpy.data.hair_curves.new("Hair strands")
    c.add_curves([k] * n)
    c.attributes["position"].data.foreach_set("vector", up(p).astype(np.float32).ravel())
    (c.attributes.get("radius") or c.attributes.new("radius", "FLOAT", "POINT")).data.foreach_set("value", (d[6].cumsum(1, dtype=np.uint8) * L["thin"]).astype(np.float32).ravel())
    colour = np.ones((n * k, 4), np.float32)
    for i in range(3):
        colour[:, i] = (d[7 + i].cumsum(1, dtype=np.uint8).ravel() / 255) ** 2
    light = np.clip((colour[:, :3].max(1) - .1) / .4, 0, 1)  # the app gives white hair more light from its neighbours than Cycles does
    light *= np.clip(1.6 - 2 * (1 - colour[:, :3].min(1) / np.maximum(colour[:, :3].max(1), 1e-4)), 0, 1)  # white only: red and blond keep their colour
    colour[:, :3] **= (1 - .75 * light * light * (3 - 2 * light))[:, None]
    c.attributes.new("colour", "FLOAT_COLOR", "POINT").data.foreach_set("color", colour.ravel())
    c.materials.append(hair_material())
    o = bpy.data.objects.new("Hair strands", c)
    where.objects.link(o)
    hold(o, rig, "Head")
    if strips:  # still there for whoever wants something lighter
        strips.hide_render = True
        strips.hide_set(True)


def hold(o, rig, bone):
    """Makes an object follow a bone from where it is now."""
    b = rig and rig.data.bones.get(bone)
    if not b:
        return
    o.parent, o.parent_type, o.parent_bone = rig, "BONE", bone
    o.matrix_parent_inverse = (rig.matrix_world @ b.matrix_local @ Matrix.Translation((0, b.length, 0))).inverted()


# ---------------------------------------------------------------- the place
def light(file, scene, where):
    e = file.extra
    W = e["world"]
    w, h = W["size"]
    env = float_image("Photohuman light", rgbe(file.view(W["data"]), w, h)[::-1])
    world = bpy.data.worlds.new("Photohuman")
    scene.world = world
    world.use_nodes = True
    t = world.node_tree
    t.nodes.clear()
    new, link = t.nodes.new, t.links.new
    out, seen, room, turn, at = new("ShaderNodeOutputWorld"), new("ShaderNodeTexEnvironment"), new("ShaderNodeBackground"), new("ShaderNodeMapping"), new("ShaderNodeTexCoord")
    c, s = W["rot"]
    back = Matrix(((c, 0, s), (0, 1, 0), (-s, 0, c)))  # from the world to the panorama, y up
    turn.inputs["Rotation"].default_value = (Matrix(((0, 0, -1), (-1, 0, 0), (0, 1, 0))) @ back @ TO_BLENDER.to_3x3().transposed()).to_euler()
    seen.image = env
    room.inputs[1].default_value = W["strength"]
    link(at.outputs["Generated"], turn.inputs[0])
    link(turn.outputs[0], seen.inputs[0])
    link(seen.outputs[0], room.inputs[0])
    link(room.outputs[0], out.inputs[0])
    B = e.get("backdrop")
    if B or e.get("colour"):  # what is behind the person, for the camera only; everything else is lit by the panorama
        plain, ray, mix = new("ShaderNodeBackground"), new("ShaderNodeLightPath"), new("ShaderNodeMixShader")
        if B:
            pic = new("ShaderNodeTexImage")
            pic.image = float_image("Photohuman backdrop", rgbe(zlib.decompressobj().decompress(file.view(B["data"]), B["width"] * B["height"] * 4), B["width"], B["height"]))
            pic.extension = "EXTEND"
            link(at.outputs["Window"], pic.inputs[0])
            link(pic.outputs[0], plain.inputs[0])
        else:
            plain.inputs[0].default_value = [*e["colour"], 1]
        link(ray.outputs["Is Camera Ray"], mix.inputs[0])
        link(room.outputs[0], mix.inputs[1])
        link(plain.outputs[0], mix.inputs[2])
        link(mix.outputs[0], out.inputs[0])
    for i, l in enumerate(e["lamps"]):
        k = max(l["irr"])
        d = bpy.data.lights.new(f"Lamp {i + 1}", "SUN")
        d.energy, d.color, d.angle = k, [x / k for x in l["irr"]], 2 * l["rad"]
        o = bpy.data.objects.new(d.name, d)
        x, y, z = l["dir"]
        o.rotation_mode = "QUATERNION"
        o.rotation_quaternion = (TO_BLENDER.to_3x3() @ Vector((x, y, z))).to_track_quat("Z", "Y")
        o.location = (0, 0, 3)
        where.objects.link(o)


# ---------------------------------------------------------------- picture
def grade(file, scene):
    """The app's film curve as compositor nodes; Blender adds only the sRGB curve after it."""
    g = file.extra["grade"]
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure, scene.view_settings.gamma = 0, 1
    fresh = hasattr(scene, "compositing_node_group")  # Blender 5
    if fresh:
        t = bpy.data.node_groups.new("Photohuman film", "CompositorNodeTree")
        scene.compositing_node_group = t
        t.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
        out = t.nodes.new("NodeGroupOutput")
    else:
        scene.use_nodes = True
        t = scene.node_tree
        t.nodes.clear()
        out = t.nodes.new("CompositorNodeComposite")
    scene.render.use_compositing = True
    new, link = t.nodes.new, t.links.new

    def math_(op, a, b=0., c=None, clamp=False):
        n = new("ShaderNodeMath" if fresh else "CompositorNodeMath")
        n.operation, n.use_clamp = op, clamp
        for i, x in enumerate((a, b)):
            if isinstance(x, (int, float)):
                n.inputs[i].default_value = x
            else:
                link(x, n.inputs[i])
        return n.outputs[0]

    add, mul, sub, div = (lambda a, b, op=op: math_(op, a, b) for op in ("ADD", "MULTIPLY", "SUBTRACT", "DIVIDE"))
    luma = lambda c: add(add(mul(c[0], LUMA[0]), mul(c[1], LUMA[1])), mul(c[2], LUMA[2]))
    toward = lambda l, x, k: add(l, mul(sub(x, l), k))
    layer, split, join = new("CompositorNodeRLayers"), new("CompositorNodeSeparateColor"), new("CompositorNodeCombineColor")
    layer.scene = scene
    link(layer.outputs["Image"], split.inputs[0])
    c = [mul(split.outputs[i], g["exposure"] * (1 + g["warmth"] * (k - 1))) for i, k in enumerate((1.08, 1, .88))]
    if abs(g["contrast"] - 1) > 1e-3:
        k = math_("POWER", div(math_("MAXIMUM", luma(c), 1e-5), .18), g["contrast"] - 1)
        c = [mul(x, k) for x in c]
    c = [add(x, .0045) for x in c]
    l = luma(c)
    c = [toward(l, x, .91) for x in c]
    c = [div(mul(x, add(mul(x, 1.2236), .0298)), add(mul(x, add(mul(x, 1.1879), .0492)), .0999)) for x in c]
    l = luma(c)
    s = math_("DIVIDE", sub(l, .5), .4, clamp=True)
    s = mul(mul(s, s), sub(3, mul(s, 2)))
    k = mul(sub(1, mul(s, .8)), .89 * g["saturation"])
    for i, x in enumerate(c):
        link(toward(l, x, k), join.inputs[i])
    link(join.outputs[0], out.inputs[0])


def picture(file, scene, cam):
    P = file.extra["picture"]
    scene.render.engine = "CYCLES"
    scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = P["width"], P["height"], 100
    scene.cycles.samples = 128
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 12
    scene.cycles.transparent_max_bounces = 32
    scene.cycles.blur_glossy = .5
    scene.cycles_curves.shape = "RIBBONS"
    p = bpy.context.preferences.addons.get("cycles")
    if p and p.preferences.compute_device_type != "NONE":  # the graphics card, if Blender has been told to use it
        scene.cycles.device = "GPU"
    scene.camera = cam


def load(path, context=None, scene=True):
    """scene: the person gets a scene of their own with light, camera and colours, if the file has them; otherwise they are added to the open one, which stays as it is. Returns the scene."""
    context = context or bpy.context
    file = File(path)
    whole = scene and file.extra
    if whole:
        here, window = bpy.data.scenes.new(file.name), context.window
        before = window and window.scene
        try:
            if window:
                window.scene = here
                return build(path, file, here, whole)
            with context.temp_override(scene=here, view_layer=here.view_layers[0]):
                return build(path, file, here, whole)
        except Exception:  # a damaged file leaves nothing behind
            if window:
                window.scene = before
            bpy.data.scenes.remove(here)
            raise
    return build(path, file, context.scene, whole)


def build(path, file, scene, whole):
    old = {k: set(getattr(bpy.data, k)) for k in ("objects", "materials")}
    bpy.ops.import_scene.gltf(filepath=path, bone_heuristic="TEMPERANCE")
    new = [o for o in bpy.data.objects if o not in old["objects"]]
    rig, cam = (next((o for o in new if o.type == k), None) for k in ("ARMATURE", "CAMERA"))
    where = bpy.data.collections.new(file.name)
    scene.collection.children.link(where)
    for o in new:
        for c in list(o.users_collection):
            c.objects.unlink(o)
        where.objects.link(o)
    if rig:
        rig.show_in_front = True
        rig.data.display_type = "STICK"
    dress([m for m in bpy.data.materials if m not in old["materials"]])
    if file.extra:
        hair(file, rig, where, next((o for o in new if o.type == "MESH" and o.name.split(".")[0] == "Hair"), None))
    if whole:
        light(file, scene, where)
        picture(file, scene, cam)
        grade(file, scene)
    elif cam:
        bpy.data.objects.remove(cam)
    return scene


class PHOTOHUMAN_OT_import(bpy.types.Operator):
    """Open a person saved from Photohuman as a 3D model"""
    bl_idname, bl_label, bl_options = "import_scene.photohuman", "Import Photohuman", {"REGISTER", "UNDO"}
    filepath: StringProperty(subtype="FILE_PATH")
    filter_glob: StringProperty(default="*.glb", options={"HIDDEN"})
    scene: BoolProperty(name="Light, camera and colours", default=True, description="Puts the person into a scene of their own with the light, camera and colours of the app, if the file has them")

    def execute(self, context):
        try:
            load(self.filepath, context, self.scene)
        except (ValueError, OSError, KeyError, IndexError, TypeError, AttributeError, RuntimeError, MemoryError, zlib.error) as e:
            self.report({"ERROR"}, str(e) if isinstance(e, (Unreadable, OSError)) else f"This file is damaged ({type(e).__name__}: {str(e).strip()})")
            return {"CANCELLED"}
        return {"FINISHED"}

    def invoke(self, context, event):
        context.window_manager.fileselect_add(self)
        return {"RUNNING_MODAL"}


def entry(self, context):
    self.layout.operator(PHOTOHUMAN_OT_import.bl_idname, text="Photohuman (.glb)")


def register():
    bpy.utils.register_class(PHOTOHUMAN_OT_import)
    bpy.types.TOPBAR_MT_file_import.append(entry)


def unregister():
    bpy.types.TOPBAR_MT_file_import.remove(entry)
    bpy.utils.unregister_class(PHOTOHUMAN_OT_import)


def main(args):
    import argparse
    a = argparse.ArgumentParser(prog="photohuman_import.py")
    a.add_argument("file")
    a.add_argument("--save")
    a.add_argument("--render")
    a.add_argument("--samples", type=int)
    a.add_argument("--percent", type=int, default=100)
    a = a.parse_args(args)
    for o in list(bpy.data.objects):  # the cube, lamp and camera of an empty Blender
        bpy.data.objects.remove(o)
    empty, scene = bpy.context.scene, load(os.path.abspath(a.file))
    if scene != empty:
        bpy.data.scenes.remove(empty)
    if a.samples:
        scene.cycles.samples = a.samples
    if a.save:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(a.save))
    if a.render:
        scene.render.resolution_percentage = a.percent
        scene.render.filepath = os.path.abspath(a.render)
        bpy.ops.render.render(write_still=True, scene=scene.name)


if __name__ == "__main__":
    if "--" in sys.argv:
        main(sys.argv[sys.argv.index("--") + 1:])
    else:
        register()
