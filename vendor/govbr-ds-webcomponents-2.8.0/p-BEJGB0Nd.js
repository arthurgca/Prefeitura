/*!
 * Construído por SERPRO
 * © https://serpro.gov.br/ - MIT License.
 */
function o(o){const t=o.closest("br-header");if(!t)return!1;const n=t.compact??t.isCompact,r=null!==t.querySelector('[slot="logo"], [slot="signature"]')||"string"==typeof t.signature&&t.signature.trim().length>0;return Boolean(n&&!r)}export{o as i}