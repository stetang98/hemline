function o(n){return n.map(c=>c.map(t=>{let e=String(t);return/^[\s]*[=+\-@]/.test(e)&&(e="'"+e),'"'+e.replaceAll('"','""')+'"'}).join(",")).join(`\r
`)+`\r
`}function r(n,c){const t=document.createElement("a"),e=URL.createObjectURL(new Blob([c],{type:"text/csv;charset=utf-8"}));t.href=e,t.download=n,t.click(),setTimeout(()=>URL.revokeObjectURL(e),2e3)}export{o as csv,r as downloadCSV};
