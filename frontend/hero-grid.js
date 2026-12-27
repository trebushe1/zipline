export function heroGrid(root,heroes,choose){
  root.replaceChildren();
  return heroes.map(h=>{
    const button=document.createElement('button'),img=document.createElement('img');
    img.src='heroes/icons/'+encodeURIComponent(h.icon);img.alt='';
    button.type='button';button.dataset.hero=h.id;
    button.append(img,document.createTextNode(h.name));
    button.onclick=()=>choose(h);
    root.append(button);
    return button;
  });
}
