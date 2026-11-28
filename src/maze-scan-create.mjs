/**
 * A physical photograph reconstructs a DIFFERENT maze, not an amendment to
 * whichever saved puzzle happens to be open. The confirmed 18x18 playing grid
 * and native Start/Finish types are historical evidence; this web scanner's
 * recognition and hole extension remain experimental.
 *
 * Crucially, no convenient placeholder Start/Finish tiles survive into a
 * scanned maze. Unapproved photographed markers cannot be silently invented,
 * and existing saved cells, personal notes and native metadata are untouched.
 */
import {newMaze} from "./maze-world.mjs";
import {applyCaptureFindings} from "./maze-recognize.mjs";

export function createMazeFromPhotoReview({
  walls=[],holes=[],markers={},theme="marble_maze",name="Photographed maze"
}={}){
  if(!Array.isArray(walls)||!Array.isArray(holes)||!markers||
     typeof markers!=="object"||Array.isArray(markers)||
     typeof theme!=="string"||!theme||typeof name!=="string"||!name)
    throw new TypeError("Expected reviewed physical maze features and a valid maze name");
  const fresh=newMaze(name,theme);
  // Default empty-maze convenience markers at (1,1) and (16,16) are not
  // observations from this photograph. Retaining them would both fabricate
  // historical scan output and suppress photographed walls in those squares.
  fresh.data.cells=[];
  return applyCaptureFindings(fresh,walls,holes,markers);
}
