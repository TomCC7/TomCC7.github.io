// Explicit text spans keep mixed prose eligible for Marginroom picker.anchor().
export default function selectableProse(){
 return tree=>{
  function walk(node){
   if(!node.children)return;
   for(const child of node.children)walk(child);
   if(node.type==='element'&&['p','td','li'].includes(node.tagName)&&node.children.some(n=>n.type!=='text')){
    node.children=node.children.map(n=>n.type==='text'&&n.value.trim()?{type:'element',tagName:'span',properties:{className:['selectable-prose']},children:[n]}:n);
   }
  }
  walk(tree);
 };
}
