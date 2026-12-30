/*!
 * Construído por SERPRO
 * © https://serpro.gov.br/ - MIT License.
 */
function n(n){let e,l=null,t=!1;const i=()=>{if(l=null,!t)return;const i=e;e=void 0,t=!1,n(i)};return{schedule(n){e=n,t=!0,null===l&&(l="function"==typeof requestAnimationFrame?requestAnimationFrame(i):window.setTimeout(i,16))},flush(){null!==l&&("function"==typeof cancelAnimationFrame?cancelAnimationFrame(l):clearTimeout(l),l=null),i()},cancel(){null!==l&&("function"==typeof cancelAnimationFrame?cancelAnimationFrame(l):clearTimeout(l)),l=null,e=void 0,t=!1}}}export{n as c}