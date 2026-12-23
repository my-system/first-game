"""
Aetheria Chronicles — Google Colab A100 Batch 3D Generator (Sequential VRAM-Safe)
Stages A (Multi-View Male Hero) -> B (Single-View Bosses/Blade/Props) -> C (Paint Textures & Download ZIP)
Never holds mv_pipe, single_pipe, and paint_pipe in VRAM simultaneously.
"""

import gc
import os
import sys
import zipfile
from PIL import Image
import torch
import trimesh

os.makedirs('/content/refs', exist_ok=True)
os.makedirs('/content/raw_meshes', exist_ok=True)
os.makedirs('/content/out_glb', exist_ok=True)

zip_path = '/content/aetheria_colab_refs.zip'
if os.path.exists(zip_path):
    with zipfile.ZipFile(zip_path, 'r') as zf:
        zf.extractall('/content/refs')
    print(f'[OK] Ekstrak referensi ke /content/refs: {sorted(os.listdir("/content/refs"))}')
else:
    raise FileNotFoundError(
        'Upload dulu file aetheria_colab_refs.zip ke /content/ di sidebar Files Colab sebelum menjalankan sel ini!'
    )

if os.path.exists('/content/Hunyuan3D-2'):
    sys.path.insert(0, '/content/Hunyuan3D-2')

from hy3dgen.rembg import BackgroundRemover
from hy3dgen.shapegen import (
    Hunyuan3DDiTFlowMatchingPipeline,
    FaceReducer,
    FloaterRemover,
    DegenerateFaceRemover,
)
from hy3dgen.texgen import Hunyuan3DPaintPipeline

rembg = BackgroundRemover()
MV_MODEL = 'tencent/Hunyuan3D-2mv'
SINGLE_MODEL = 'tencent/Hunyuan3D-2'

float_rm = FloaterRemover()
degen_rm = DegenerateFaceRemover()
face_red = FaceReducer()

SINGLE_JOBS = [
    ('boss_colossus_ref.png', 'boss_colossus.glb', 20000),
    ('boss_frostfang_ref.png', 'boss_frostfang.glb', 20000),
    ('boss_ignis_ref.png', 'boss_ignis.glb', 22000),
    ('skill_meteor_blade_ref.png', 'skill_meteor_blade.glb', 12000),
    ('prop_aetheria_tree_ref.png', 'aetheria_tree.glb', 7000),
    ('prop_aetheria_pillar_ref.png', 'aetheria_ruin_pillar.glb', 7000),
]


def free_vram():
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()


def reduce_and_save_raw(mesh, out_raw_path: str, max_faces: int):
    mesh = float_rm(mesh)
    mesh = degen_rm(mesh)
    mesh = face_red(mesh, max_facenum=max_faces)
    mesh.export(out_raw_path)
    print(f'  [RAW] Tersimpan {out_raw_path} (<= {max_faces} tris)')


# --- STAGE A: Multi-View Characters (Astral Heroine + Male Hero) ---
MV_JOBS = [
    (
        'astral_hero.glb',
        ['astral_hero_front.png', 'astral_hero_back.png', 'astral_hero_side.png'],
        32000,
        108,
    ),
    (
        'character_male.glb',
        ['male_hero_front.png', 'male_hero_back.png', 'male_hero_side.png'],
        28000,
        42,
    ),
]
pending_mv = [
    (out_name, refs, max_faces, seed)
    for (out_name, refs, max_faces, seed) in MV_JOBS
    if not os.path.exists(f'/content/out_glb/{out_name}')
    and not os.path.exists(f'/content/raw_meshes/{out_name}')
    and all(os.path.exists(f'/content/refs/{n}') for n in refs)
]
if pending_mv:
    print(f'[STAGE A] Memuat mv_pipe -> generate {len(pending_mv)} karakter multi-view...')
    mv_pipe = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(
        MV_MODEL,
        subfolder='hunyuan3d-dit-v2-mv',
        variant='fp16',
        use_safetensors=True,
    )
    for out_name, refs, max_faces, seed in pending_mv:
        print(f'  Multi-view shape {refs} -> {out_name}...')
        front_img = rembg(Image.open(f'/content/refs/{refs[0]}').convert('RGBA'))
        back_img = rembg(Image.open(f'/content/refs/{refs[1]}').convert('RGBA'))
        side_img = rembg(Image.open(f'/content/refs/{refs[2]}').convert('RGBA'))
        mesh = mv_pipe(
            image={'front': front_img, 'back': back_img, 'right': side_img},
            num_inference_steps=35,
            octree_resolution=320,
            generator=torch.manual_seed(seed),
        )[0]
        reduce_and_save_raw(mesh, f'/content/raw_meshes/{out_name}', max_faces=max_faces)
        del mesh
        free_vram()
    del mv_pipe
    free_vram()
else:
    print('[STAGE A] Lewati (semua raw/out multi-view sudah ada atau ref tidak ditemukan).')

# --- STAGE B: Single-View Bosses, Skill Blade & Map Prop Shapes ---
pending_single = [
    (src, out, tris)
    for (src, out, tris) in SINGLE_JOBS
    if os.path.exists(f'/content/refs/{src}')
    and not os.path.exists(f'/content/out_glb/{out}')
    and not os.path.exists(f'/content/raw_meshes/{out}')
]
if pending_single:
    print(f'[STAGE B] Memuat single_pipe -> {len(pending_single)} model...')
    single_pipe = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(
        SINGLE_MODEL,
        subfolder='hunyuan3d-dit-v2-0',
        use_safetensors=True,
    )
    for src_name, out_name, max_tris in pending_single:
        print(f'  Shape {src_name} -> {out_name}...')
        ref = rembg(Image.open(f'/content/refs/{src_name}').convert('RGBA'))
        mesh = single_pipe(
            image=ref,
            num_inference_steps=30,
            octree_resolution=280,
            generator=torch.manual_seed(77),
        )[0]
        reduce_and_save_raw(mesh, f'/content/raw_meshes/{out_name}', max_faces=max_tris)
        del mesh
        free_vram()
    del single_pipe
    free_vram()
else:
    print('[STAGE B] Lewati (semua raw/out single-view sudah ada).')

# --- STAGE C: Paint Textures Sequentially (Resumable per file) ---
PAINT_JOBS = [
    ('astral_hero_front.png', 'astral_hero.glb'),
    ('male_hero_front.png', 'character_male.glb'),
] + [(src, out) for (src, out, _) in SINGLE_JOBS]
pending_paint = [
    (src, out)
    for (src, out) in PAINT_JOBS
    if os.path.exists(f'/content/raw_meshes/{out}') and not os.path.exists(f'/content/out_glb/{out}')
]
if pending_paint:
    print(f'[STAGE C] Memuat paint_pipe -> mewarnai {len(pending_paint)} model...')
    paint_pipe = Hunyuan3DPaintPipeline.from_pretrained(SINGLE_MODEL)
    for src_name, out_name in pending_paint:
        raw_path = f'/content/raw_meshes/{out_name}'
        out_path = f'/content/out_glb/{out_name}'
        print(f'  Painting {out_name} memakai {src_name}...')
        ref = rembg(Image.open(f'/content/refs/{src_name}').convert('RGBA'))
        raw_mesh = trimesh.load(raw_path, force='mesh')
        textured = paint_pipe(raw_mesh, image=ref)
        textured.export(out_path)
        size_mb = os.path.getsize(out_path) / (1024 * 1024)
        print(f'  -> Selesai {out_path} ({size_mb:.2f} MB)')
        del raw_mesh, textured
        free_vram()
    del paint_pipe
    free_vram()
else:
    print('[STAGE C] Semua model sudah selesai di-texture.')

# --- Zip & Auto-Download ---
out_zip = '/content/aetheria_new_models.zip'
with zipfile.ZipFile(out_zip, 'w', zipfile.ZIP_DEFLATED) as zf:
    for fn in sorted(os.listdir('/content/out_glb')):
        if fn.endswith('.glb'):
            zf.write(os.path.join('/content/out_glb', fn), fn)

print(f'\n[SELESAI] Total .glb: {sorted(os.listdir("/content/out_glb"))} -> {out_zip}')
try:
    from google.colab import files
    files.download(out_zip)
except Exception as exc:
    print(f'[INFO] Download otomatis dilewati ({exc}); unduh manual dari sidebar Files: {out_zip}')
