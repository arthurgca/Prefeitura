/*!
 * Construído por SERPRO
 * © https://serpro.gov.br/ - MIT License.
 */
const r=(r,t=0,e="forward",n=()=>!0)=>{if(0===r.length)return-1;let f=t;for(let t=0;t<r.length-1;t++)if(f=o(f,r.length,e),n(r[f]))return f;return n(r[t])?t:-1},t=(t,o,e="forward",n=()=>!0)=>{const f=t.indexOf(o);if(-1===f)return;const a=r(t,f,e,n);return a>=0?t[a]:void 0},o=(r,t,o)=>(t+(r+("forward"===o?1:-1)))%t;export{r as a,t as g}