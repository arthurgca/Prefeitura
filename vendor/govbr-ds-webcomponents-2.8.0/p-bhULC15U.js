/*!
 * Construído por SERPRO
 * © https://serpro.gov.br/ - MIT License.
 */
const e=({event:e,href:t,target:a,navigationMode:n="native",brNavigate:v})=>!(!t||(e=>0!==e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)(e)||a&&"_self"!==a||"event"!==n||!v?.emit({event:e,href:t})?.defaultPrevented||(e.preventDefault(),0));export{e as h}