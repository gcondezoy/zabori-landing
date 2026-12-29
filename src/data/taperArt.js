// Fondo de "Arma tu plato": imagen del envase VACÍO visto desde arriba + dónde cae cada ingrediente.
// Para usar una FOTO REAL del envase del cliente: subirla a public/img/taper/, cambiar `img` y `aspect`,
// y ajustar las posiciones (en % del ancho/alto de la imagen) para que coincidan con sus compartimentos.
//   l = izquierda, t = arriba, w = ancho, h = alto, r = redondeo de las esquinas (CSS)
export const taperArt = {
  img: '/img/taper/top-bagazo.svg',
  aspect: '4 / 3',
  slots: {
    main: { l: 7.5, t: 10, w: 47.5, h: 80, r: '20px' },
    carb: { l: 58, t: 10, w: 34.5, h: 38, r: '18px' },
    veg: { l: 58, t: 52, w: 34.5, h: 38, r: '18px' },
  },
}
