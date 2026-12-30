/*!
 * Construído por SERPRO
 * © https://serpro.gov.br/ - MIT License.
 */
function n(n){return n.nodeType===Node.ELEMENT_NODE}function r(n){return n.nodeType===Node.TEXT_NODE}function t(t){return t.assignedNodes({flatten:!0}).some((t=>!!n(t)||r(t)&&""!==t.textContent.trim()))}function o(n,r){return Array.from(n.children).some((n=>n.getAttribute("slot")===r))}function u(t){return Array.from(t.childNodes).some((t=>(!n(t)||!t.hasAttribute("slot"))&&(r(t)?""!==t.textContent.trim():n(t))))}export{t as a,u as b,o as h}