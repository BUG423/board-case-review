// EDA top view: footprint and component in mil, output mm with Y down.
function project([px,py],[ox,oy],[cx,cy],deg){
  if(![px,py,ox,oy,cx,cy,deg].every(Number.isFinite)) throw TypeError('invalid coordinate')
  const t=deg*Math.PI/180, x=px-ox,y=py-oy
  return [(cx+x*Math.cos(t)-y*Math.sin(t))*.0254,
          -(cy+x*Math.sin(t)+y*Math.cos(t))*.0254]
}
function clearance(edges,center,width,margin){
  if(!edges.length||![...edges,center,width,margin].every(Number.isFinite)||width<=0||margin<0) throw RangeError('invalid span')
  const left=Math.min(...edges)-(center-width/2)
  const right=center+width/2-Math.max(...edges)
  return {left,right,pass:Math.min(left,right)+1e-8>=margin}
}
module.exports={project,clearance}
