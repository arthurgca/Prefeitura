/*!
 * Construído por SERPRO
 * © https://serpro.gov.br/ - MIT License.
 */
function r(r){const n=`b${function(){const r=globalThis.crypto;if(!r)throw new Error("A API Web Crypto é necessária para gerar IDs de componentes.");if(r?.randomUUID)return r.randomUUID().replace(/-/g,"").slice(0,16);if(r?.getRandomValues){const n=r.getRandomValues(new Uint32Array(3));return Array.from(n).map((r=>r.toString(36))).join("").slice(0,16)}throw new Error("A API Web Crypto não expõe randomUUID nem getRandomValues.")}()}`;return r?`${r}-${n}`:n}export{r as g}