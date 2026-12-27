# Opens a file from "Export to Blender" the way it looked in Photohuman: materials with light under the skin, real hair curves, the light of the place, camera, backdrop
# and the film curve. Blender's own glTF import does shapes, bones and expressions; everything else comes from the data the app put into the file.
#
# As an add-on: Edit > Preferences > Add-ons > Install from Disk, then File > Import > Photohuman (.glb).
# From a terminal: blender -P photohuman_import.py -- person.glb [--save person.blend] [--render picture.png] [--samples 256]
bl_info = {"name": "Photohuman import", "author": "Photohuman", "version": (1, 0, 0), "blender": (4, 5, 0), "location": "File > Import > Photohuman (.glb)", "description": "People from Photohuman with hair, light and camera", "category": "Import-Export"}

import json
import math
import os
import struct
import sys
import tempfile

import bpy
import numpy as np
from bpy.props import StringProperty
from mathutils import Matrix, Vector

LUMA = (.2126, .7152, .0722)
TO_BLENDER = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))  # glTF has y up


class File:
    def __init__(self, path):
        with open(path, "rb") as f:
            self.raw = f.read()
        magic, _, _, n, kind = struct.unpack_from("<5I", self.raw)
        if magic != 0x46546C67 or kind != 0x4E4F534A:
            raise ValueError("This is not a .glb file")
        self.json = json.loads(self.raw[20:20 + n])
        self.start = 28 + n
        self.extra = self.json["asset"].get("extras", {}).get("photohuman")
        if not self.extra:
            raise ValueError("This .glb file does not come from Photohuman")

    def view(self, i, kind=np.uint8):
        v = self.json["bufferViews"][i]
        return np.frombuffer(self.raw, kind, v["byteLength"] // np.dtype(kind).itemsize, self.start + v.get("byteOffset", 0))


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


def rgbe(d, w, h, bias):
    d = d.reshape(h, w, 4).astype(np.float32)
    return (d[..., :3] + bias) * np.exp2(d[..., 3:] - 136) * (d[..., 3:] > 0)


# ---------------------------------------------------------------- materials
def put(node, name, value):
    if name in node.inputs:
        node.inputs[name].default_value = value


def principled(mat):
    return next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def surface_map(mat):
    """The picture with scattering (red), roughness (green) and metal (blue), split into channels."""
    t = mat.node_tree
    for n in t.nodes:
        if n.type == "TEX_IMAGE" and n.image and n.image.name.split(".")[0].endswith("surface"):
            s = t.nodes.new("ShaderNodeSeparateColor")
            t.links.new(n.outputs[0], s.inputs[0])
            return s


def scattering(mat, extra, amount=None):
    t, b = mat.node_tree, principled(mat)
    b.subsurface_method = "RANDOM_WALK"
    put(b, "Subsurface Radius", [max(r, 1e-6) / max(extra["scatter"][0], 1e-6) for r in extra["scatter"]])
    put(b, "Subsurface Scale", max(extra["scatter"][0], 1e-6))
    s = surface_map(mat) if amount is None else None
    if s:
        t.links.new(s.outputs[0], b.inputs["Subsurface Weight"])
    else:
        put(b, "Subsurface Weight", amount or 0)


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


def dress(mats, extra):
    for m in mats:
        kind = m.get("photohuman")
        if not kind or not m.node_tree:
            continue
        if kind in ("lens", "clear", "stone"):
            c = list(principled(m).inputs["Base Color"].default_value)
            glass(m, [1, 1, 1, 1] if kind == "stone" else c, 2.417 if kind == "stone" else 1.5, kind == "lens")
            continue
        b = principled(m)
        put(b, "IOR", {"skin": 1.4, "eye": 1.376, "mouth": 1.45}.get(kind, 1.5))
        if kind == "skin":
            scattering(m, extra)
        elif kind == "mouth":
            scattering(m, extra, m.get("scatter", 0))
        elif kind == "eye":
            put(b, "Specular IOR Level", 0)
            put(b, "Coat Weight", 1)
            put(b, "Coat Roughness", .03)
            put(b, "Coat IOR", 1.376)
        elif kind == "cloth":
            put(b, "Sheen Weight", min(1, float(m.get("sheen", 0))))
            put(b, "Sheen Roughness", .5)
            put(b, "Specular IOR Level", .3)


# ---------------------------------------------------------------- hair
def hair_material(name, shine):
    m = bpy.data.materials.new("Hair " + name)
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


def hair(file, rig, where):
    for L in file.extra["hair"]:
        n, k = L["strands"], L["points"]
        c = bpy.data.hair_curves.new("Hair " + L["name"])
        c.add_curves([k] * n)
        c.attributes["position"].data.foreach_set("vector", up(file.view(L["position"], np.float32).reshape(-1, 3)).astype(np.float32).ravel())
        (c.attributes.get("radius") or c.attributes.new("radius", "FLOAT", "POINT")).data.foreach_set("value", file.view(L["radius"], np.float32))
        colour = (file.view(L["colour"], np.uint16) / 65535).astype(np.float32).reshape(-1, 4)
        light = np.clip((colour[:, :3].max(1) - .1) / .4, 0, 1)  # the app gives white hair more light from its neighbours than Cycles does
        light *= np.clip(1.6 - 2 * (1 - colour[:, :3].min(1) / np.maximum(colour[:, :3].max(1), 1e-4)), 0, 1)  # white only: red and blond keep their colour
        colour[:, :3] **= (1 - .75 * light * light * (3 - 2 * light))[:, None]
        c.attributes.new("colour", "FLOAT_COLOR", "POINT").data.foreach_set("color", colour.ravel())
        c.materials.append(hair_material(L["name"], L["rough"]))
        o = bpy.data.objects.new("Hair " + L["name"], c)
        where.objects.link(o)
        hold(o, rig, "head")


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
    env = float_image("Photohuman light", rgbe(file.view(W["data"])[:w * h * 4], w, h, .5)[::-1])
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
    if B:  # only the camera sees it; everything else is lit by the panorama
        pic, plain, ray, mix = new("ShaderNodeTexImage"), new("ShaderNodeBackground"), new("ShaderNodeLightPath"), new("ShaderNodeMixShader")
        pic.image = float_image("Photohuman backdrop", rgbe(file.view(B["data"]), B["width"], B["height"], .5))
        pic.extension = "EXTEND"
        link(at.outputs["Window"], pic.inputs[0])
        link(pic.outputs[0], plain.inputs[0])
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


def room(file, where):
    """The model of the place, hidden at first: the backdrop is the finished picture of it from this camera. Show it for other views."""
    R = file.extra.get("room")
    if not R:
        return
    d, n = file.view(R["data"]).tobytes(), R["verts"]
    v = np.frombuffer(d, np.dtype([("p", "<i2", 3), ("uv", "<u2", 2)]), n)
    tri = np.frombuffer(d, "<u2", offset=n * 10)
    p = v["p"] * R["scale"]
    c, s = R["turn"]
    p = np.stack([c * p[:, 0] + s * p[:, 2], p[:, 1] + R["floor"], -s * p[:, 0] + c * p[:, 2]], -1)
    m = bpy.data.meshes.new("Room")
    m.from_pydata(up(p).tolist(), [], tri[:len(tri) // 3 * 3].reshape(-1, 3).tolist())
    uv = v["uv"][np.array([l.vertex_index for l in m.loops])] / 65535
    uv[:, 1] = 1 - uv[:, 1]
    m.uv_layers.new(name="UVMap").data.foreach_set("uv", uv.astype(np.float32).ravel())
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, "room.webp")
        with open(path, "wb") as f:
            f.write(file.view(R["picture"]).tobytes())
        im = bpy.data.images.load(path)
        im.colorspace_settings.name = "Non-Color"
        im.alpha_mode = "CHANNEL_PACKED"
        im.pack()
    mat = bpy.data.materials.new("Room")
    mat.use_nodes = True
    t = mat.node_tree
    t.nodes.clear()
    new, link = t.nodes.new, t.links.new
    pic, split, join, glow, clear, mix, out = (new(x) for x in ("ShaderNodeTexImage", "ShaderNodeSeparateColor", "ShaderNodeCombineColor", "ShaderNodeEmission", "ShaderNodeBsdfTransparent", "ShaderNodeMixShader", "ShaderNodeOutputMaterial"))
    pic.image = im
    link(pic.outputs[0], split.inputs[0])
    a, b = R["enc"]
    for i in range(3):  # the picture is stored as a logarithm of the light
        q = split.outputs[i]
        for op, first, second in (("MULTIPLY", None, math.log2(1 + a * b)), ("POWER", 2, None), ("SUBTRACT", None, 1), ("DIVIDE", None, a)):
            x = new("ShaderNodeMath")
            x.operation = op
            x.inputs[0].default_value = first or 0
            x.inputs[1].default_value = second or 0
            link(q, x.inputs[1 if first else 0])
            q = x.outputs[0]
        link(q, join.inputs[i])
    glow.inputs[1].default_value = file.extra["world"]["strength"]
    link(join.outputs[0], glow.inputs[0])
    link(pic.outputs[1], mix.inputs[0])
    link(clear.outputs[0], mix.inputs[1])
    link(glow.outputs[0], mix.inputs[2])
    link(mix.outputs[0], out.inputs[0])
    m.materials.append(mat)
    o = bpy.data.objects.new("Room", m)
    where.objects.link(o)
    o.hide_render = True
    o.hide_set(True)
    for k in ("diffuse", "glossy", "transmission", "volume_scatter", "shadow"):
        setattr(o, "visible_" + k, False)


# ---------------------------------------------------------------- picture
def grade(file, scene):
    """The app's film curve as compositor nodes; Blender adds only the sRGB curve after it."""
    g, P = file.extra["grade"], file.extra["picture"]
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
    w, h = P["width"], P["height"]
    y, x = np.mgrid[0:h, 0:w]
    r = np.clip((1.25 - np.hypot((x + .5) / w * w / h - .5 * w / h, (y + .5) / h - .5)), 0, 1)
    edge = new("CompositorNodeImage")
    edge.image = float_image("Photohuman vignette", np.repeat((1 - g["vignette"] * (1 - r * r * (3 - 2 * r)))[..., None], 3, 2))
    dark = new("CompositorNodeSeparateColor")
    link(edge.outputs[0], dark.inputs[0])
    c = [mul(mul(split.outputs[i], dark.outputs[0]), g["exposure"] * (1 + g["warmth"] * (k - 1))) for i, k in enumerate((1.08, 1, .88))]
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


def gpu(scene):
    """Cycles on the graphics card if Blender finds one it can use."""
    p = bpy.context.preferences.addons.get("cycles")
    if not p:
        return
    p = p.preferences
    for kind in ("OPTIX", "CUDA", "HIP", "METAL", "ONEAPI"):
        try:
            p.compute_device_type = kind
            p.get_devices()
        except TypeError:
            continue
        found = [d for d in p.devices if d.type == kind]
        if found:
            for d in p.devices:
                d.use = d.type == kind
            scene.cycles.device = "GPU"
            return
    p.compute_device_type = "NONE"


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
    gpu(scene)
    if cam:
        scene.camera = cam
        cam.data.dof.focus_distance = file.extra["focus"]


def load(path, context=None):
    context = context or bpy.context
    file, scene = File(path), context.scene
    old = {k: set(getattr(bpy.data, k)) for k in ("objects", "materials")}
    bpy.ops.import_scene.gltf(filepath=path, bone_heuristic="TEMPERANCE")
    new = [o for o in bpy.data.objects if o not in old["objects"]]
    rig, cam = (next((o for o in new if o.type == k), None) for k in ("ARMATURE", "CAMERA"))
    where = bpy.data.collections.new(file.extra["name"])
    scene.collection.children.link(where)
    for o in new:
        for c in list(o.users_collection):
            c.objects.unlink(o)
        where.objects.link(o)
        if o.type == "MESH":
            o.data.shade_smooth() if not o.data.has_custom_normals else None
    if rig:
        rig.show_in_front = True
        rig.data.display_type = "STICK"
    dress([m for m in bpy.data.materials if m not in old["materials"]], file.extra)
    hair(file, rig, where)
    light(file, scene, where)
    room(file, where)
    picture(file, scene, cam)
    grade(file, scene)
    return where


class PHOTOHUMAN_OT_import(bpy.types.Operator):
    """Open a person exported from Photohuman"""
    bl_idname, bl_label, bl_options = "import_scene.photohuman", "Import Photohuman", {"REGISTER", "UNDO"}
    filepath: StringProperty(subtype="FILE_PATH")
    filter_glob: StringProperty(default="*.glb", options={"HIDDEN"})

    def execute(self, context):
        try:
            load(self.filepath, context)
        except (ValueError, OSError) as e:
            self.report({"ERROR"}, str(e))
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
    load(os.path.abspath(a.file))
    scene = bpy.context.scene
    if a.samples:
        scene.cycles.samples = a.samples
    if a.save:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(a.save))
    if a.render:
        scene.render.resolution_percentage = a.percent
        scene.render.filepath = os.path.abspath(a.render)
        bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    if "--" in sys.argv:
        main(sys.argv[sys.argv.index("--") + 1:])
    else:
        register()
