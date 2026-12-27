(()=>{
  const menu=document.querySelector('.profile-menu');
  if(!menu)return;
  const toggle=menu.querySelector('button'),links=menu.querySelector('#profile-links');
  function open(on){
    menu.classList.toggle('open',on);
    toggle.setAttribute('aria-expanded',String(on));
    if(on)links.style.right=Math.min(0,menu.getBoundingClientRect().right-links.offsetWidth-8)+'px';
  }
  menu.onpointerenter=e=>{if(e.pointerType==='mouse')open(true)};
  menu.onpointerleave=e=>{if(e.pointerType==='mouse'&&!links.contains(document.activeElement))open(false)};
  toggle.onclick=e=>open(e.detail>0&&matchMedia('(hover:hover)').matches||!menu.classList.contains('open'));
  menu.onkeydown=e=>{
    if(e.key==='Escape'){open(false);toggle.focus()}
    if(e.key==='ArrowDown'){e.preventDefault();open(true);links.querySelector('a').focus()}
  };
  menu.onfocusout=e=>{if(!menu.contains(e.relatedTarget))open(false)};
  document.addEventListener('pointerdown',e=>{if(!menu.contains(e.target))open(false)});
})();
