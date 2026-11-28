import test from "node:test";
import assert from "node:assert/strict";
import {newMaze} from "../src/maze-world.mjs";
import {newLibrary,addMaze,activeDocument} from "../src/maze-library.mjs";
import {createMazeFromPhotoReview} from "../src/maze-scan-create.mjs";
import {readFileSync} from "node:fs";

const positions=(maze,type)=>maze.data.cells.filter(cell=>cell.type===type)
  .map(cell=>cell.position.map(Number)).sort((a,b)=>a[2]-b[2]||a[0]-b[0]);

test("scanning creates an independent 18 x 18 maze with ONLY observed cells",()=>{
  const current=newMaze("Original authored puzzle","space");
  current.data.cells.push({type:"gate",position:["9","0","9"],
    variant:"7",originalOtherField:{keep:true}});
  current.extraOriginalMetadata={source:"saved puzzle"};
  current.repropagation={physicalHoles:[{position:["6","0","6"],kind:"earlier"}]};
  const old=JSON.stringify(current);
  const {maze,appliedWalls,annotatedHoles,movedMarkers}=createMazeFromPhotoReview({
    name:"Measured board",theme:"hedge",
    walls:[{x:1,z:1},{x:9,z:9},{x:16,z:16}],
    holes:[{x:5,z:5,cx:140,cy:140}],
    markers:{entrance:{x:2,z:2},exit:{x:15,z:15}}
  });
  assert.equal(maze.name,"Measured board");
  assert.equal(maze.data.theme,"hedge");
  assert.deepEqual(maze.data.scale,["18","1","18"]);
  assert.deepEqual(positions(maze,"wall"),[[1,0,1],[9,0,9],[16,0,16]]);
  assert.deepEqual(positions(maze,"entrance"),[[2,0,2]]);
  assert.deepEqual(positions(maze,"exit"),[[15,0,15]]);
  assert.equal(appliedWalls,3);
  assert.equal(annotatedHoles,1);
  assert.equal(movedMarkers,2);
  assert.equal(maze.repropagation.physicalHoles.length,1);
  assert.equal(maze.extraOriginalMetadata,undefined);
  assert.deepEqual(positions(maze,"gate"),[]);
  assert.equal(JSON.stringify(current),old,"Existing maze and original fields are untouched");
  const collection=addMaze(newLibrary(current,"original",1),maze,
    {id:"scan",updated:2});
  assert.equal(collection.entries.length,2);
  assert.equal(collection.entries[0].id,"original");
  assert.equal(JSON.stringify(collection.entries[0].document),old);
  assert.equal(activeDocument(collection).name,"Measured board");
});

test("no marker guess is silently imported, including the default blank-maze markers",()=>{
  const {maze,appliedWalls,movedMarkers}=createMazeFromPhotoReview({
    walls:[{x:1,z:1},{x:16,z:16},{x:7,z:7}]
  });
  assert.equal(appliedWalls,3);
  assert.equal(movedMarkers,0);
  assert.deepEqual(positions(maze,"entrance"),[]);
  assert.deepEqual(positions(maze,"exit"),[]);
  assert.deepEqual(positions(maze,"wall"),[[1,0,1],[7,0,7],[16,0,16]]);
});

test("a photographed hole excludes a conflicting wall without inventing a marker",()=>{
  const result=createMazeFromPhotoReview({
    walls:[{x:5,z:5},{x:4,z:4}],
    holes:[{x:5,z:5,cx:5.1,cy:5.1}],
    markers:{entrance:{x:5,z:5}}
  });
  assert.deepEqual(positions(result.maze,"wall"),[[4,0,4]]);
  assert.deepEqual(positions(result.maze,"entrance"),[]);
  assert.equal(result.annotatedHoles,1);
  assert.equal(result.movedMarkers,0);
  assert.equal(result.maze.repropagation.physicalHoles.length,1);
});

test("invalid review payload fails without modifying existing saved documents",()=>{
  const base=newMaze("Keep","marble_maze");
  const original=JSON.stringify(base);
  for(const input of [
    {walls:null},{holes:"bad"},{markers:null},{name:""},{theme:null}
  ]) assert.throws(()=>createMazeFromPhotoReview(input),TypeError);
  assert.equal(JSON.stringify(base),original);
});

test("camera review offers separate scanned-maze creation, retaining explicit add-to-current",()=>{
  const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
  const app=readFileSync(new URL("../src/app.mjs",import.meta.url),"utf8");
  const shell=readFileSync(new URL("../sw.js",import.meta.url),"utf8");
  assert.match(html,/id="applyScanButton"[^>]*>Create new maze from scan</);
  assert.match(html,/id="addScanToCurrentButton"/);
  assert.match(app,/createMazeFromPhotoReview\(/);
  assert.match(app,/activateLibrary\(addMaze\(library,scanned\)/);
  assert.match(app,/if\(!persist\(\)\)return alert\("Save unavailable\. Export your current maze before creating a scanned maze\."\)/);
  assert.match(app,/el\("addScanToCurrentButton"\)\.addEventListener\("click"/);
  assert.match(shell,/\.\/src\/maze-scan-create\.mjs/);
  assert.match(shell,/\.\/src\/maze-photo-grid\.mjs/);
  assert.match(shell,/\.\/src\/maze-photo-reference-export\.mjs/);
});
