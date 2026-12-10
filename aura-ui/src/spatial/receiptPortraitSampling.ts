/**
 * Deterministic bounded triangle allocation. A very small surface can be
 * visually important (eyelash, button, pupil): a single global stride can
 * skip it altogether. Reserve one draw for each nonempty primitive then
 * allocate the remainder proportional to unsampled triangle counts.
 */
export function allocatePortraitTriangleSamples(
  triangleCounts:readonly number[], requestedBudget:number,
):readonly number[]{
  if(!Number.isSafeInteger(requestedBudget)||requestedBudget<triangleCounts.length||
    !triangleCounts.length||triangleCounts.length>600||
    triangleCounts.some(triangles=>!Number.isSafeInteger(triangles)||triangles<1||triangles>900_000)){
    throw Error("Yerel GLB için örneklenebilir yüzey sayısı geçersiz.");
  }
  const total=triangleCounts.reduce((running,count)=>running+count,0);
  const target=Math.min(total,requestedBudget);
  if(target===total)return [...triangleCounts];
  const remainderBudget=target-triangleCounts.length;
  const unsampled=total-triangleCounts.length;
  // Remainders are integer numerators under the same denominator. Sorting
  // by integer avoids rounding quirks and breaks ties by source order.
  const layout=triangleCounts.map((count,index)=>{
    const numerator=(count-1)*remainderBudget;
    const extra=Math.floor(numerator/unsampled);
    return {index,count:1+extra,remainder:numerator-extra*unsampled};
  });
  const unassigned=target-layout.reduce((running,row)=>running+row.count,0);
  const order=[...layout].sort((a,b)=>b.remainder-a.remainder||a.index-b.index);
  for(let i=0;i<unassigned;i++)order[i].count++;
  return layout.map(row=>row.count);
}

/** Sample the center of each equal fraction of an ordered primitive,
 * avoiding guaranteed preference for only the first or only the last faces. */
export function portraitSampledTriangle(index:number,count:number,samples:number):number{
  return Math.floor(((2*index+1)*count)/(2*samples));
}
