import runner from '../worker/enhance_take.py?raw'

export async function packageGuide(zip,options){
 const {width,height,fps,frames,prompt,strength,seed}=options
 if(frames<2||frames>81||options.ai||typeof prompt!=='string'||!prompt.trim()||prompt.length>640||
   !Number.isInteger(seed)||seed<0||seed>2147483647||!(strength>=.1&&strength<=.9))throw Error('Check the AI take settings.')
 const files={
  'Take.json':JSON.stringify({width,height,fps,frames,prompt,strength,seed},null,2),
  'Enhance.py':runner,
  'README.txt':`Forma3D · Local video-to-video

Extract the complete archive. The numbered PNGs are your original camera guide.
To verify the take in this folder, run
python Enhance.py --validate

For inference, use a local CUDA PyTorch environment with Diffusers (WanVideoToVideoPipeline),
Accelerate, Transformers, ftfy, sentencepiece, safetensors, Pillow, imageio and imageio-ffmpeg.
Provide the directory of a local Wan-AI/Wan2.1-T2V-1.3B-Diffusers checkpoint.
The runner uses local weights only. Review the script before running.

python Enhance.py --model "D:/Models/Wan2.1-T2V-1.3B-Diffusers"

Each run saves separate PNGs and a silent MP4 in a new folder. Input fits within
832 by 480 (or portrait equivalent) at multiples of 16. Shorter takes reduce VRAM.
Try a single continuous shot. Reduce strength in Take.json if faces or details drift.
No recordings, workspace data, account credentials or model weights are included.
`
 }
 for(const [name,content] of Object.entries(files))await zip.push(new Blob([content]),0,name)
}
