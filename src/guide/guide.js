// Barre réduite du guide : visible dès que le grand en-tête est sorti de l'écran.
// Sans ce script, la page reste complète, simplement sans la barre.
const barre = document.getElementById('reduite');
// Le sommaire de la barre est une copie de celui de la page : une seule liste à tenir.
barre.querySelector('nav').append(...[...document.querySelectorAll('.sommaire a')].map((lien) => lien.cloneNode(true)));
new IntersectionObserver(([entete]) => barre.classList.toggle('visible', !entete.isIntersecting))
  .observe(document.getElementById('haut'));
