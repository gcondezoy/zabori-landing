// Datos del negocio. Reemplazar los placeholders cuando el cliente los entregue.
export const site = {
  name: 'Zabori',
  slogan: 'El sabor de elegir bien',
  tagline: 'Menú casero del día',
  whatsapp: '51981108461',
  whatsappLabel: '981 108 461',
  instagram: 'https://www.instagram.com/zabori_darkkitchen/',
  instagramLabel: '@zabori_darkkitchen',
  address: 'Av. Carlos Izaguirre 1036, Los Olivos',
  street: 'Av. Carlos Izaguirre 1036', district: 'Los Olivos',
  mapsUrl: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent('Av. Carlos Izaguirre 1036, Los Olivos, Lima, Perú'),
  // Billeteras: el cliente paga y envía la captura por WhatsApp; se confirma en el panel ("Marcar pagado").
  // holder y legal.razonSocial vacíos a propósito: la titular no quiere su nombre en la web.
  // qr = ruta de la imagen del QR. number vacío a propósito: la titular no quiere publicar su celular (seguridad).
  wallets: {
    yape: { label: 'Yape', logo: '/img/pagos/logo-yape.webp', number: '', holder: '', qr: '/img/pagos/qr-yape.png' },
    plin: { label: 'Plin', logo: '/img/pagos/logo-plin.webp', number: '', holder: '', qr: '/img/pagos/qr-plin.png' },
  },
  schedule: 'Lunes a sábado · 11:00 a 15:00',
  openDays: [1, 2, 3, 4, 5, 6], // 0 = domingo
  openHour: 11,
  closeHour: 15,
  menuPrice: 12, // S/ precio único de todos los menús del día (se cambia desde el panel, Carta)
  deliveryFee: 3, // S/ por delivery
  freeDeliveryFrom: 40, // S/ pedido mínimo para delivery gratis
  // Datos para Términos y Privacidad. Lo que esté vacío se muestra como pendiente en esas páginas.
  // draft: mientras sea true, se avisa que los textos están pendientes de revisión legal.
  legal: { draft: false, razonSocial: '', ruc: '10407435970',domicilio: '', email: 'zaborifood@gmail.com', bancoDatos: '' },
  adminDemoPin: 'zabori', // solo para el panel en modo demo (sin Supabase); con Supabase se usa la tabla admins
}

export const money = (n) => `S/ ${n.toFixed(2)}`
