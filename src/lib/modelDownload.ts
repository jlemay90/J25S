// First-party model endpoint: https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm
// An explicit user action downloads a compatible WebGPU bundle directly into this PWA's OPFS.
// No generation prompts, captures, API keys or Hub data are sent to the model host.

export const GEMMA_WEB_MODEL = Object.freeze({
  fileName: 'gemma-4-E2B-it-web.task',
  url: 'https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/main/gemma-4-E2B-it-web.task',
  expectedBytes: 2_003_697_664,
  minHeadroomBytes: 200 * 1024 * 1024,
});
const modelDir = 'gemma_edge_models';
export type ModelDownloadProgress = (percent:number, message:string)=>void;

export async function downloadWebGemmaToOpfs(
  onProgress:ModelDownloadProgress,
  signal?:AbortSignal
):Promise<{fileName:string,sizeMB:number,alreadyPresent:boolean}> {
  if (typeof window==='undefined' || !window.isSecureContext)
    throw new Error('Use an installed HTTPS J Phone Agent app, not an insecure editor preview.');
  if (!navigator.storage || typeof navigator.storage.getDirectory!=='function')
    throw new Error('This browser does not offer Origin Private File System storage.');
  if (signal?.aborted) throw new DOMException('Cancelled','AbortError');

  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle(modelDir,{create:true});
  try {
    const existing=await dir.getFileHandle(GEMMA_WEB_MODEL.fileName,{create:false});
    if ((await existing.getFile()).size===GEMMA_WEB_MODEL.expectedBytes) {
      onProgress(100,'Model already downloaded; ready to boot.');
      return {fileName:GEMMA_WEB_MODEL.fileName,sizeMB:Math.round(GEMMA_WEB_MODEL.expectedBytes/1048576),alreadyPresent:true};
    }
  } catch { /* No completed file cached. */ }

  const estimate=await navigator.storage.estimate();
  const free=(estimate.quota??0)-(estimate.usage??0);
  const needed=GEMMA_WEB_MODEL.expectedBytes+GEMMA_WEB_MODEL.minHeadroomBytes;
  if (!estimate.quota || free<needed)
    throw new Error('Insufficient browser storage allocation. Need about 2.1 GB free for Gemma plus headroom. Check phone storage and Chrome site storage.');

  // A download starts only after the user's explicit button press. HTTP redirects stay
  // on the model host/CDN and never include captures, keys, or query content.
  onProgress(0,'Connecting to the model host (Wi-Fi recommended)...');
  const response=await fetch(GEMMA_WEB_MODEL.url,{
    method:'GET',mode:'cors',cache:'no-store',redirect:'follow',
    credentials:'omit',referrerPolicy:'no-referrer',signal,
  });
  if(!response.ok || !response.body)
    throw new Error('Model server did not provide a readable download stream (HTTP '+response.status+').');
  const reported=Number(response.headers.get('content-length'));
  if(reported && reported!==GEMMA_WEB_MODEL.expectedBytes)
    throw new Error('Unexpected model size from server; refusing to replace local model.');

  const handle=await dir.getFileHandle(GEMMA_WEB_MODEL.fileName,{create:true});
  const writer=await handle.createWritable();
  let downloaded=0;
  let closed=false;
  try {
    const reader=response.body.getReader();
    try {
      while(true){
        if(signal?.aborted) throw new DOMException('Cancelled','AbortError');
        const {done,value}=await reader.read();
        if(done)break;
        if(!value?.byteLength)continue;
        downloaded+=value.byteLength;
        if(downloaded>GEMMA_WEB_MODEL.expectedBytes)throw new Error('Model stream exceeded expected size.');
        await writer.write(value as Uint8Array<ArrayBuffer>);
        onProgress(Math.floor(downloaded/GEMMA_WEB_MODEL.expectedBytes*100),'Downloading model directly to phone storage...');
      }
    } finally {reader.releaseLock();}
    if(downloaded!==GEMMA_WEB_MODEL.expectedBytes)
      throw new Error('Incomplete model download; expected '+GEMMA_WEB_MODEL.expectedBytes+' bytes, got '+downloaded+'.');
    await writer.close();
    closed=true;
    const finalFile=await handle.getFile();
    if(finalFile.size!==GEMMA_WEB_MODEL.expectedBytes)
      throw new Error('Saved model size did not match expected size.');
    onProgress(100,'Download verified by byte count; ready to boot Gemma.');
    return {fileName:finalFile.name,sizeMB:Math.round(finalFile.size/1048576),alreadyPresent:false};
  } catch (error) {
    if(!closed){try{await writer.abort()}catch{/* browser may have closed stream */}}
    try{await dir.removeEntry(GEMMA_WEB_MODEL.fileName)}catch{/* incomplete model cleanup attempted */}
    throw error;
  }
}
