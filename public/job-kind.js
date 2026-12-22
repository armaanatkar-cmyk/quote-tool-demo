/**
 * Is this quote about building or replacing a staircase (treads, risers, railing, stringers)?
 * Storage, cabinets or pull-outs built UNDER the stairs are cabinetry, not stair work, so they never get the
 * staircase questions (whole staircase or treads, oak species, railing, landings).
 */
export const isStairwork=(title='')=>{
 const text=String(title??'');
 if(!/stair|tread|riser/i.test(text))return false;
 return !/\b(?:cabinet(?:s|ry)?|storage|pull-?outs?|drawers?|closets?|wardrobes?|shelv(?:es|ing)|shelf|built-?ins?|vanity|cupboards?)\b/i.test(text);
};
