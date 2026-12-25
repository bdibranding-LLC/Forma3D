"""Render a local, silent Wan video-to-video take. Does not acquire weights."""
import argparse
import json
import os
from pathlib import Path
import struct

os.environ['HF_HUB_OFFLINE'] = '1'
os.environ['TRANSFORMERS_OFFLINE'] = '1'
os.environ['HF_HUB_DISABLE_TELEMETRY'] = '1'


def read_take(folder):
    spec = json.loads((folder / 'Take.json').read_text(encoding='utf-8'))
    n, fps = spec['frames'], spec['fps']
    if type(n) is not int or not 2 <= n <= 81 or fps not in (24, 25, 30, 60):
        raise ValueError('Select one take with 2 to 81 frames.')
    if not .1 <= spec['strength'] <= .9 or not 0 <= spec['seed'] <= 2147483647:
        raise ValueError('Invalid strength or seed.')
    paths = [folder / f'Frame-{i+1:06}.png' for i in range(n)]
    size = spec['width'], spec['height']
    if min(size) < 32 or max(size) > 4096:
        raise ValueError('Unexpected size.')
    for path in paths:
        with path.open('rb') as f:
            header = f.read(24)
        if header[:8] != b'\x89PNG\r\n\x1a\n' or struct.unpack('>II', header[16:24]) != size:
            raise ValueError('Frame does not match Take.json. Extract the full ZIP.')
    return paths, spec


def render(folder, model):
    paths, spec = read_take(folder)
    if not model or not (model / 'model_index.json').is_file():
        raise ValueError('Specify --model followed by the local Wan 2.1 T2V 1.3B Diffusers directory.')
    from PIL import Image
    import torch
    from diffusers import AutoencoderKLWan, WanVideoToVideoPipeline
    from diffusers.utils import export_to_video
    if not torch.cuda.is_available():
        raise RuntimeError('This local runner requires CUDA-enabled PyTorch.')
    scale = min(1., 832 / max(spec['width'], spec['height']), 480 / min(spec['width'], spec['height']))
    w, h = (max(32, round(spec[key] * scale / 16) * 16) for key in ('width', 'height'))
    frames = []
    for p in paths:
        with Image.open(p) as source:
            frames.append(source.convert('RGB').resize((w, h), Image.Resampling.LANCZOS))
    # Wan compresses groups of four temporal samples after its first frame.
    frames += [frames[-1]] * ((1 - len(frames)) % 4)
    opts = dict(local_files_only=True, use_safetensors=True)
    vae = AutoencoderKLWan.from_pretrained(str(model), subfolder='vae', torch_dtype=torch.float32, **opts)
    dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
    pipe = WanVideoToVideoPipeline.from_pretrained(str(model), vae=vae, torch_dtype=dtype, **opts)
    pipe.enable_model_cpu_offload()
    if hasattr(vae, 'enable_tiling'):
        vae.enable_tiling()
    with torch.inference_mode():
        result = pipe(video=frames, height=h, width=w, prompt=spec['prompt'],
                      negative_prompt='flicker, unstable anatomy, blur, changing faces, distorted hands',
                      num_inference_steps=30, guidance_scale=5., strength=spec['strength'],
                      generator=torch.Generator(device='cpu').manual_seed(spec['seed']), output_type='pil')
    enhanced = result.frames[0][:len(paths)]
    if len(enhanced) != len(paths):
        raise RuntimeError('Unexpected output frame count.')
    from tempfile import mkdtemp
    dest = Path(mkdtemp(prefix='Wan-', dir=folder))
    for i, image in enumerate(enhanced):
        image.save(dest / f'Frame-{i+1:06}.png')
    export_to_video(enhanced, str(dest / 'Enhanced.mp4'), fps=spec['fps'])
    print('Saved', dest)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--model', type=Path)
    parser.add_argument('--validate', action='store_true')
    args = parser.parse_args()
    root = Path(__file__).resolve().parent
    if args.validate:
        print('Guide verified', len(read_take(root)[0]), 'frames')
    else:
        render(root, args.model)
