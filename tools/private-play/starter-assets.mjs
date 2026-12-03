import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
export const STARTER_ARTWORK=Object.freeze({
 'starter-diesel.webp':Object.freeze({bytes:67694,sha256:'2b904fb221f4fc492d7dcf91c255d278f21632234c4ea687b21a9ed8e5a55b34'}),
 'starter-electric.webp':Object.freeze({bytes:50496,sha256:'6ae405d793ba2458cbd4e8ed1a2196edf1270d387cf039953579040bb6a481a5'})
});
export async function verifyStarterAssets(dir){
 for(const [name,expected] of Object.entries(STARTER_ARTWORK)){
  const bytes=await readFile(resolve(dir,'branding',name)).catch(()=>{throw Error('Missing UI-04 artwork: '+name+'. Restore Railway_CEO_UI04_Private_Assets.zip.');});
  if(bytes.length!==expected.bytes||bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WEBP'||createHash('sha256').update(bytes).digest('hex')!==expected.sha256)throw Error('UI-04 artwork identity mismatch: '+name);
 }
}
