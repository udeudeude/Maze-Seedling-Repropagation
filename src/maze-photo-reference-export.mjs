/**
 * A reproducible, opt-in reference for ONE independently annotated photograph.
 * The JSON contains only human labels, geometric registration, and a SHA-256
 * fingerprint of rectified RGBA pixels. No photograph or original maze document
 * is embedded, uploaded or silently persisted.
 *
 * This is a research interchange format, not part of the Seedling JSON schema.
 * The annotator's completeness checkbox is an attestation, NOT verification of
 * the original scanner, physical grid or labeling accuracy.
 */
import {photoReferenceLabels} from "./maze-photo-reference.mjs";
import {homographyForCorners} from "./maze-capture.mjs";
import {suggestWalls} from "./maze-recognize.mjs";
import {compareScanReview,compareHoleCenters} from "./maze-scan-evaluation.mjs";

export async function fingerprintRectifiedPixels(image,subtle=globalThis.crypto?.subtle) {
  if(!Number.isInteger(image?.width)||!Number.isInteger(image?.height)||
      image.width<16||image.height<16||
      image.data?.length!==image.width*image.height*4||
      !subtle||typeof subtle.digest!=="function")
    throw new TypeError("Rectified RGBA pixels and secure SHA-256 support required");
  const result=await subtle.digest("SHA-256",image.data);
  return Array.from(new Uint8Array(result),value=>value.toString(16).padStart(2,"0")).join("");
}

const isObject=value=>value!==null&&typeof value==="object"&&!Array.isArray(value);
const validSize=size=>isObject(size)&&Number.isInteger(size.width)&&
  Number.isInteger(size.height)&&size.width>=16&&size.height>=16&&
  size.width<=16384&&size.height<=16384;

function checkedLabels(labels,columns,rows,width,height){
  if(!isObject(labels)||!["walls","holes","markers"].every(name=>Array.isArray(labels[name])))
    throw new TypeError("Expected complete wall, hole and marker reference arrays");
  const cell=(point)=>{
    if(!isObject(point)||!Number.isInteger(point.x)||!Number.isInteger(point.z)||
        point.x<0||point.x>=columns||point.z<0||point.z>=rows)
      throw new RangeError("Reference label is outside the photographed grid");
    return point.x+","+point.z;
  };
  const walls=new Set(),holes=new Set(),roles=new Set();
  for(const wall of labels.walls){
    const key=cell(wall);
    if(walls.has(key))throw new Error("Duplicate reference wall");
    walls.add(key);
  }
  for(const hole of labels.holes){
    const key=cell(hole);
    if(holes.has(key))throw new Error("Duplicate reference hole");
    holes.add(key);
    if(!Number.isFinite(hole.cx)||!Number.isFinite(hole.cy)||
        hole.cx<0||hole.cy<0||hole.cx>=width||hole.cy>=height||
        Math.floor(hole.cx*columns/width)!==hole.x||
        Math.floor(hole.cy*rows/height)!==hole.z)
      throw new RangeError("A reference hole center must lie in its labeled square");
  }
  for(const marker of labels.markers){
    cell(marker);
    if(!["entrance","exit"].includes(marker.type)||
        roles.has(marker.type))throw new Error("Duplicate or unknown reference marker");
    roles.add(marker.type);
  }
  return {
    walls:labels.walls.map(({x,z})=>({x,z}))
      .sort((a,b)=>a.z-b.z||a.x-b.x),
    holes:labels.holes.map(({x,z,cx,cy})=>({x,z,cx,cy}))
      .sort((a,b)=>a.z-b.z||a.x-b.x),
    markers:labels.markers.map(({type,x,z})=>({type,x,z}))
      .sort((a,b)=>a.type.localeCompare(b.type))
  };
}

/**
 * Include enough geometry to re-create the exact rectified pixel plane from
 * the person's *separately retained* source photo. Pixel digest prevents a
 * different alignment or image from silently inheriting these labels.
 */
export function makePhotoReferencePackage({
  reference,photoHash,sourceSize,rectifiedSize,corners,insets,
  columns=18,rows=18,complete=false
}={}){
  if(complete!==true)throw new Error("Full manual photographic review has not been attested");
  if(typeof photoHash!=="string"||!/^[a-f0-9]{64}$/.test(photoHash))
    throw new TypeError("Expected a SHA-256 rectified photograph fingerprint");
  if(!validSize(sourceSize)||!validSize(rectifiedSize)||
      !Number.isInteger(columns)||!Number.isInteger(rows)||
      columns<2||rows<2||columns>60||rows>60||
      rectifiedSize.width<columns||rectifiedSize.height<rows)
    throw new TypeError("Invalid image or physical grid dimensions");
  if(!Array.isArray(corners)||corners.length!==4||
      corners.some(point=>!isObject(point)||!Number.isFinite(point.x)||
      !Number.isFinite(point.y)||point.x<0||point.y<0||
      point.x>sourceSize.width-1||point.y>sourceSize.height-1))
    throw new TypeError("Expected four valid source-photograph corners");
  homographyForCorners(corners);
  const edges=["top","right","bottom","left"];
  if(!isObject(insets)||Object.keys(insets).length!==4||
      edges.some(edge=>!Number.isFinite(insets[edge])||
        insets[edge]<0||insets[edge]>.2))
    throw new TypeError("Invalid four-sided printed-grid margins");
  const labels=checkedLabels(
    reference?.walls instanceof Set?photoReferenceLabels(reference):reference,
    columns,rows,rectifiedSize.width,rectifiedSize.height);
  return {
    format:"maze-repropagation-photo-reference-v1",
    coverage:"annotator-attests-every-square; not externally verified",
    pixelPlane:"post-perspective/post-inset RGBA; no image included",
    rectifiedSha256:photoHash,
    grid:{columns,rows},
    sourceSize:{width:sourceSize.width,height:sourceSize.height},
    rectifiedSize:{width:rectifiedSize.width,height:rectifiedSize.height},
    corners:corners.map(({x,y})=>({x,y})),
    insets:Object.fromEntries(edges.map(edge=>[edge,insets[edge]])),
    labels
  };
}

/** Refuse a mismatched image or grid: a good score against the wrong photo is meaningless. */
export function readPhotoReferencePackage(json,{expectedHash,expectedGrid}={}){
  const value=typeof json==="string"?JSON.parse(json):json;
  if(!isObject(value)||value.format!=="maze-repropagation-photo-reference-v1"||
      value.coverage!=="annotator-attests-every-square; not externally verified"||
      value.pixelPlane!=="post-perspective/post-inset RGBA; no image included")
    throw new Error("Not a completed independent photograph reference");
  const validated=makePhotoReferencePackage({
    reference:value.labels,photoHash:value.rectifiedSha256,
    sourceSize:value.sourceSize,rectifiedSize:value.rectifiedSize,
    corners:value.corners,insets:value.insets,
    columns:value.grid?.columns,rows:value.grid?.rows,complete:true
  });
  if(expectedHash!==undefined&&validated.rectifiedSha256!==expectedHash)
    throw new Error("Reference was made from different pixels or alignment");
  if(expectedGrid!==undefined&&(validated.grid.columns!==expectedGrid.columns||
      validated.grid.rows!==expectedGrid.rows))
    throw new Error("Reference grid dimensions do not match");
  return validated;
}


/**
 * Rerun the real classifier against the identical annotated pixel plane.
 * Requires the original photo to be rectified again by the same geometry.
 * Rejecting an image mismatch is essential: crop sensitivity previously
 * reassigned four out of five holes to different physical-grid cells.
 *
 * A suspended scanner is explicitly identified; its zero suggestions are
 * NOT reported as evidence that its classifier achieved useful accuracy.
 */
export async function scorePhotoReferencePackage(packet,image,
  {sensitivity=.5,subtle=globalThis.crypto?.subtle}={}){
  if(!Number.isFinite(sensitivity)||sensitivity<0||sensitivity>1)
    throw new RangeError("Expected detection sensitivity from 0 to 1");
  if(!image||!Number.isInteger(image.width)||!Number.isInteger(image.height)||
      image.data?.length!==image.width*image.height*4)
    throw new TypeError("Expected a rectified pixel plane");
  // Take a snapshot before awaiting the fingerprint: the exact SAME pixels
  // must be hashed and scored even if a camera view is updated concurrently.
  const pixels={width:image.width,height:image.height,
    data:new Uint8ClampedArray(image.data)};
  const hash=await fingerprintRectifiedPixels(pixels,subtle);
  const reference=readPhotoReferencePackage(packet,{expectedHash:hash});
  if(pixels.width!==reference.rectifiedSize.width||
      pixels.height!==reference.rectifiedSize.height)
    throw new Error("Reference rectified dimensions do not match");
  const {columns,rows}=reference.grid;
  const found=suggestWalls(pixels,{columns,rows,sensitivity});
  const reviewed=reference.labels;
  const suggested={walls:found.suggestions??[],
    holes:found.holes??[],markers:found.markers??[]};
  return {
    referenceSha256:hash,grid:{columns,rows},sensitivity,
    scanQuality:found.quality,
    scannerWithheldProposals:["grid-mismatch","grid-offset","grid-skew",
      "dense-perforations","low-contrast"].includes(found.quality),
    cellAgreement:compareScanReview({columns,rows,suggested,reviewed}),
    holeCenterAgreement:compareHoleCenters({suggested:suggested.holes,
      reviewed:reviewed.holes,width:pixels.width,height:pixels.height,
      columns,rows}),
    limits:"One manually labeled photograph with unverified grid registration; "+
      "not a physical camera validation or original Seedling recognition score"
  };
}
