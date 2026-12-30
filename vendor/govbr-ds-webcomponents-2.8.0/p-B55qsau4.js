/*!
 * Construído por SERPRO
 * © https://serpro.gov.br/ - MIT License.
 */
const n=()=>"undefined"!=typeof HTMLDialogElement&&"function"==typeof HTMLDialogElement.prototype.showModal,e=(n,e)=>{if(null===n||!n.isConnected)return!1;if(!e)return(n=>{if(n.open||n.hasAttribute("open"))try{"function"==typeof n.close?n.close():n.removeAttribute("open")}catch{n.removeAttribute("open")}})(n),!1;if(n.open)return"function"==typeof n.showModal;if("function"==typeof n.showModal)try{return n.showModal(),!0}catch{return n.setAttribute("open",""),!1}return n.setAttribute("open",""),!1};export{e as a,n as s}