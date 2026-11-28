import test from "node:test";
import assert from "node:assert/strict";
import {webcrypto,createHash} from "node:crypto";
import {newPhotoReference,editPhotoReference} from "../src/maze-photo-reference.mjs";
import {fingerprintRectifiedPixels,makePhotoReferencePackage,
  readPhotoReferencePackage,scorePhotoReferencePackage} from "../src/maze-photo-reference-export.mjs";

const corners=[
  {x:10,y:10},{x:189,y:10},{x:189,y:189},{x:10,y:189}
];
const settings={
  photoHash:"a".repeat(64),sourceSize:{width:200,height:200},
  rectifiedSize:{width:180,height:180},
  corners,insets:{top:0,right:0,bottom:0,left:0},
  columns:18,rows:18,complete:true
};
function reference(){
  let r=newPhotoReference();
  r=editPhotoReference(r,{mode:"walls",x:3,z:5,columns:18,rows:18});
  r=editPhotoReference(r,{mode:"walls",x:4,z:5,columns:18,rows:18});
  r=editPhotoReference(r,{mode:"holes",x:4,z:6,cx:45,cy:65,
    width:180,height:180,columns:18,rows:18});
  r=editPhotoReference(r,{mode:"markers",x:1,z:1,markerBrush:"entrance",
    columns:18,rows:18});
  r=editPhotoReference(r,{mode:"markers",x:16,z:16,markerBrush:"exit",
    columns:18,rows:18});
  return r;
}

test("fingerprint is SHA-256 of actual rectified pixel bytes, not dimensions",async()=>{
  const image={width:16,height:16,data:new Uint8ClampedArray(16*16*4).fill(223)};
  const expected=createHash("sha256").update(image.data).digest("hex");
  assert.equal(await fingerprintRectifiedPixels(image,webcrypto.subtle),expected);
  image.data[11]=100;
  assert.notEqual(await fingerprintRectifiedPixels(image,webcrypto.subtle),expected);
  await assert.rejects(fingerprintRectifiedPixels({...image,data:new Uint8Array(3)},
    webcrypto.subtle),/Rectified/);
  await assert.rejects(fingerprintRectifiedPixels(image,null),/SHA-256/);
});

test("independent labels round-trip with enough registration to reproduce image",()=>{
  const source=reference();
  const originalCells=source.walls.size;
  const packet=makePhotoReferencePackage({...settings,reference:source});
  const serialized=JSON.stringify(packet);
  const result=readPhotoReferencePackage(serialized,{
    expectedHash:settings.photoHash,expectedGrid:{columns:18,rows:18}
  });
  assert.deepEqual(result,packet);
  assert.deepEqual(packet.labels.walls,[{x:3,z:5},{x:4,z:5}]);
  assert.deepEqual(packet.labels.holes,[{x:4,z:6,cx:45,cy:65}]);
  assert.equal(packet.labels.markers.length,2);
  assert.equal(source.walls.size,originalCells);
  assert.equal(packet.rectifiedSha256,settings.photoHash);
  assert.equal(packet.coverage,"annotator-attests-every-square; not externally verified");
  assert.equal(serialized.includes("image/png"),false);
  assert.equal(serialized.includes("data:image"),false);
  assert.equal(Object.hasOwn(packet,"photo"),false);
  assert.equal(Object.hasOwn(packet,"maze"),false);
  assert.equal(Object.hasOwn(packet,"suggested"),false);
});

test("prevents self-scoring through a different rectification or digital grid",()=>{
  const payload=makePhotoReferencePackage({...settings,reference:reference()});
  assert.throws(()=>readPhotoReferencePackage(payload,{
    expectedHash:"b".repeat(64)}),/different pixels or alignment/);
  assert.throws(()=>readPhotoReferencePackage(payload,{
    expectedGrid:{columns:17,rows:18}}),/grid dimensions/);
  assert.throws(()=>makePhotoReferencePackage({
    ...settings,reference:reference(),complete:false
  }),/not been attested/);
  assert.throws(()=>makePhotoReferencePackage({
    ...settings,reference:reference(),photoHash:"broken"
  }),/SHA-256/);
  assert.throws(()=>makePhotoReferencePackage({
    ...settings,reference:reference(),corners:[corners[0],corners[2],corners[1],corners[3]]
  }),/perimeter/);
  assert.throws(()=>makePhotoReferencePackage({
    ...settings,reference:reference(),insets:{...settings.insets,left:.4}
  }),/margins/);
  assert.throws(()=>readPhotoReferencePackage({
    ...payload,format:"original-maze"
  }),/Not a completed/);
});

test("rejects duplicate, malformed and misregistered human labels",()=>{
  const valid=makePhotoReferencePackage({...settings,reference:reference()});
  const fail=labels=>assert.throws(()=>makePhotoReferencePackage({
    ...settings,reference:labels
  }));
  fail({...valid.labels,walls:[{x:3,z:5},{x:3,z:5}]});
  fail({...valid.labels,walls:[{x:18,z:5}]});
  fail({...valid.labels,holes:[{x:4,z:6,cx:75,cy:65}]});
  fail({...valid.labels,holes:[{x:4,z:6,cx:NaN,cy:65}]});
  fail({...valid.labels,markers:[{type:"entrance",x:1,z:1},
    {type:"entrance",x:2,z:2}]});
  fail({...valid.labels,markers:[{type:"unrecovered",x:1,z:1}]});
  fail({...valid.labels,holes:undefined});
});


test("a retained human reference scores only identical pixels and reports abstention",async()=>{
  const image={width:180,height:180,
    data:new Uint8ClampedArray(180*180*4)};
  for(let i=0;i<image.data.length;i+=4){
    image.data[i]=210;image.data[i+1]=210;image.data[i+2]=210;
    image.data[i+3]=255;
  }
  const original=new Uint8ClampedArray(image.data);
  const photoHash=await fingerprintRectifiedPixels(image,webcrypto.subtle);
  const packet=makePhotoReferencePackage({...settings,photoHash,reference:reference()});
  const measured=await scorePhotoReferencePackage(packet,image,{
    sensitivity:.5,subtle:webcrypto.subtle});
  assert.equal(measured.referenceSha256,photoHash);
  assert.deepEqual(measured.grid,{columns:18,rows:18});
  assert.equal(measured.scannerWithheldProposals,true);
  assert.equal(measured.cellAgreement.walls.misses,2);
  assert.equal(measured.cellAgreement.holes.misses,1);
  assert.equal(measured.cellAgreement.start.misses,1);
  assert.equal(measured.holeCenterAgreement.misses,1);
  assert.deepEqual(image.data,original,"Scoring must not alter the photograph");
  image.data[100]=90;
  await assert.rejects(scorePhotoReferencePackage(packet,image,{
    subtle:webcrypto.subtle}),/different pixels or alignment/);
  await assert.rejects(scorePhotoReferencePackage(packet,image,{
    subtle:webcrypto.subtle,sensitivity:2}),/sensitivity/);
});
