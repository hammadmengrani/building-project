# Raster2Seq CPU inference container
# Host Python version is not changed; Python 3.10 is isolated inside this image.

FROM python:3.10.13-slim-bookworm

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HF_HOME=/root/.cache/huggingface

RUN apt-get update && apt-get install -y --no-install-recommends \
    git \
    git-lfs \
    build-essential \
    libgl1 \
    libglib2.0-0 \
    tesseract-ocr \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Clone the official Raster2Seq repository.
RUN git clone --depth 1 https://github.com/Cornell-VAILab/Raster2Seq.git

WORKDIR /app/Raster2Seq

# Install CPU-only PyTorch matching the notebook's tested environment.
RUN python -m pip install --upgrade pip setuptools wheel && \
    python -m pip install \
      torch==2.3.1 torchvision==0.18.1 \
      --index-url https://download.pytorch.org/whl/cpu

# Dependencies used in the notebook's inference setup.
RUN python -m pip install \
    opencv-python-headless \
    numpy==1.26.4 \
    matplotlib==3.6.2 \
    imageio==2.19.3 \
    scipy==1.11.4 \
    fvcore \
    cloudpickle==2.1.0 \
    omegaconf==2.2.2 \
    fairscale==0.4.6 \
    timm==0.5.4 \
    shapely==1.8.2 \
    tqdm==4.64.0 \
    huggingface_hub \
    pycocotools \
    descartes \
    webcolors \
    drawsvg \
    cairosvg \
    plyfile \
    svgpathtools==1.2.4 \
    svgwrite==1.2.1 \
    plotly \
    pytesseract

# Patch deformable attention to use its PyTorch CPU implementation when
# the CUDA extension is unavailable. This follows the CPU fallback used
# in the user's successful notebook.
RUN python - <<'PY'
from pathlib import Path

p = Path("models/ops/functions/ms_deform_attn_func.py")
s = p.read_text()

old_import = "import MultiScaleDeformableAttention as MSDA"
new_import = """try:
    import MultiScaleDeformableAttention as MSDA
except ImportError:
    MSDA = None"""

if old_import in s:
    s = s.replace(old_import, new_import, 1)
elif "MSDA = None" not in s:
    raise RuntimeError("Could not locate MSDA import to patch.")

old_forward = """        output = MSDA.ms_deform_attn_forward(
            value, value_spatial_shapes, value_level_start_index, sampling_locations, attention_weights, ctx.im2col_step)"""

new_forward = """        if value.is_cuda and MSDA is not None:
            output = MSDA.ms_deform_attn_forward(
                value, value_spatial_shapes, value_level_start_index, sampling_locations, attention_weights, ctx.im2col_step)
        else:
            output = ms_deform_attn_core_pytorch(
                value, value_spatial_shapes, sampling_locations, attention_weights)"""

if old_forward in s:
    s = s.replace(old_forward, new_forward, 1)
elif "ms_deform_attn_core_pytorch(" not in s:
    raise RuntimeError("Could not locate MSDA forward call to patch.")

p.write_text(s)
PY


# CPU timing fallback for Raster2Seq inference.
RUN python - <<'PY'
from pathlib import Path

p = Path("predict.py")
s = p.read_text()

if "import time" not in s:
    s = "import time\n" + s

old_start = "    starter, ender = torch.cuda.Event(enable_timing=True), torch.cuda.Event(enable_timing=True)"
new_start = "    total_time = 0.0"

old_record = "        starter.record()"
new_record = "        batch_start = time.perf_counter()"

old_end = """        ender.record()
        torch.cuda.synchronize()
        total_time += starter.elapsed_time(ender) / len(data_loader_eval)"""

new_end = """        batch_elapsed = time.perf_counter() - batch_start
        total_time += batch_elapsed / len(data_loader_eval)"""

for old, new, label in [
    (old_start, new_start, "CUDA timer initialization"),
    (old_record, new_record, "CUDA timer start"),
    (old_end, new_end, "CUDA timer end")
]:
    if old not in s:
        raise RuntimeError(f"Could not find {label} in predict.py")
    s = s.replace(old, new, 1)

p.write_text(s)
print("CPU timing patch applied successfully.")
PY

RUN mkdir -p data/custom_test pred_outputs/custom_cpu

# Default command: run CubiCasa5K pretrained inference on CPU.
CMD ["python", "predict.py", "--dataset_name=cubicasa", "--dataset_root=data/custom_test", "--checkpoint=hf:cubicasa5k", "--output_dir=pred_outputs/custom_cpu", "--semantic_classes=12", "--input_channels=3", "--device=cpu", "--batch_size=1", "--num_workers=0", "--poly2seq", "--seq_len=512", "--num_bins=32", "--disable_poly_refine", "--dec_attn_concat_src", "--per_token_sem_loss", "--use_anchor", "--ema4eval", "--save_pred"]
