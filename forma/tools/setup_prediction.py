"""Download the pinned Google GNM Head Prediction source and verified weights."""

from hashlib import file_digest
from pathlib import Path
from shutil import copyfileobj
from urllib.request import urlopen
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1] / ".runtime"
GNM = "69a73d4e70c0daacdb2af9e71cc8e52260868781"
HUB = "https://huggingface.co/google/"
GLR = HUB + "glr-v4/resolve/main/v4_0/tflite/glr_head_small/"
GMR = HUB + "gmr-v4/resolve/main/v4_0/tflite/gmr_head/"


def digest(path):
    with path.open("rb") as f:
        return file_digest(f, "sha256").hexdigest()


def get(name, url, sha):
    dest = ROOT / name
    dest.parent.mkdir(exist_ok=True, parents=True)
    print("Checking", name, flush=True)
    if dest.is_file() and digest(dest) == sha:
        return dest
    partial = dest.with_suffix(".part")
    with urlopen(url, timeout=120) as response, partial.open("wb") as out:
        copyfileobj(response, out, 1 << 20)
    if digest(partial) != sha:
        raise ValueError("Unexpected SHA-256 for " + name)
    partial.replace(dest)
    return dest


if __name__ == "__main__":
    source = get(
        "google.zip",
        "https://codeload.github.com/google/gnm/zip/" + GNM,
        "42b7f149c191358ca7953a3942091f83320c54cc85c29f465bae8da7a242b5ea",
    )
    with ZipFile(source) as archive:
        for name in archive.namelist():
            rel = Path(*Path(name).parts[1:])
            if rel.suffix == ".py" or rel.name == "LICENSE":
                dst = ROOT / "google" / rel
                dst.parent.mkdir(parents=True, exist_ok=True)
                dst.write_bytes(archive.read(name))
    get(
        "gnm_head.npz",
        HUB + "gnm-v4/resolve/main/v4_0/gnm_head.npz",
        "89bfb586614cf9baf7afbbe552877d6e96ea9d1877117fb8d01ebca0b0a2fc44",
    )
    get(
        "glr/metadata.json",
        GLR + "metadata.json",
        "6e3426d4e9d84eeef0fc6fd29b00ed01ce7ea57d7da85e729a00c16bf41102b2",
    )
    get(
        "glr/model.tflite",
        GLR + "model.tflite",
        "3bc19356b095dd4973e9781c771eb0838787f7dc5c3e1544b56c7670d01cb174",
    )
    get(
        "gmr/metadata.json",
        GMR + "metadata.json",
        "2f5a27643cbf29a6d534668f2228aa8b86e2d701e61c9c78d19225025dad15e8",
    )
    get(
        "gmr/model.tflite",
        GMR + "model.tflite",
        "6ad55f8ce0404940b7ac1da758ec7a663f7b433de20f6d3146c41506ddf7e877",
    )
    get(
        "hair.tflite",
        "https://storage.googleapis.com/mediapipe-models/image_segmenter/hair_segmenter/float32/1/hair_segmenter.tflite",
        "2628cf3ce5f695f604cbea2841e00befcaa3624bf80caf3664bef2656d59bf84",
    )
