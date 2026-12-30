/*!
 * Construído por SERPRO
 * © https://serpro.gov.br/ - MIT License.
 */
function t(t,B=2){if(0===t)return"0 Bytes";const e=Math.max(B,0),r=Math.floor(Math.log(t)/Math.log(1024));return`${Number.parseFloat((t/1024**r).toFixed(e))} ${["Bytes","KB","MB","GB","TB","PB","EB","ZB","YB"][r]}`}export{t as f}