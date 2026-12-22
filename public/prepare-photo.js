// Shrink a project photo in the browser before it is sent. The original file's metadata is dropped by re-encoding.
export async function preparePhoto(file,{maxSide=1400}={}){
 if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('Choose a JPEG, PNG or WebP photo.');
 if(file.size>15000000)throw Error('Choose a photo smaller than 15 MB.');
 const bitmap=await createImageBitmap(file);
 try{
  if(bitmap.width*bitmap.height>40000000)throw Error('This photo is too large. Please use a smaller version.');
  const scale=Math.min(1,maxSide/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(bitmap,0,0,canvas.width,canvas.height);
  let blob=null;
  for(const quality of [0.86,0.74,0.6]){blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));if(blob && blob.size<=1000000)break;}
  if(!blob || blob.size>1000000)throw Error('Could not resize this photo. Try a smaller image.');
  const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(Error('Could not read this photo.'));reader.readAsDataURL(blob);});
  return {name:file.name.slice(0,120)||'Project photo',mediaType:'image/jpeg',data};
 }finally{bitmap.close();}
}
