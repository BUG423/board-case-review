'use strict'
// Use only the alternatives and exposed limits. No policy labels or wording.
// Stable sort leaves an exact tie with the first surviving displayed option.
const {grade}=require('./twin-agent')
function controls(d,custom){
 const rules=['first','motion','extraWidth','netWeb']
 const scores={}
 for(const metric of rules){
  const guesses=d.tasks.map(t=>{
   const allowed=t.alternatives.filter(a=>
    a.netWeb>=t.requiredWeb&&a.worstSides.every((v,i)=>v>=t.requiredSide[i]))
   if(metric!=='first'){
    const order=metric==='netWeb'?-1:1
    allowed.sort((a,b)=>order*(a[metric]-b[metric]))
   }
   return [t.key,allowed[0]?.label||'HOLD']
  })
  const results=grade(d,Object.fromEntries(guesses),custom)
  scores[metric]=results.filter(r=>r.correct).length
 }
 return scores
}
module.exports={controls}
if(require.main===module){
 const {d,custom}=require('./holdout-run').setup()
 console.log(JSON.stringify({count:d.tasks.length,controls:controls(d,custom)}))
}
