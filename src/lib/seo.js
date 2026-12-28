// Ficha del negocio para Google (datos estructurados). Se arma desde site.js y vite.config.js la escribe
// dentro del HTML al compilar: así la leen también los buscadores y apps que no ejecutan JavaScript.
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const hh = (h) => `${String(h).padStart(2, '0')}:00`

export const SITE_URL = 'https://zabori-dk.com/'

export function businessSchema(site) {
  const restaurant = {
    '@type': 'Restaurant',
    '@id': `${SITE_URL}#negocio`,
    name: site.name,
    slogan: site.slogan,
    description: `Menú casero del día y arma tu plato a tu gusto, con delivery y recojo en ${site.district}, Lima.`,
    url: SITE_URL,
    image: `${SITE_URL}og-image.jpg`,
    logo: `${SITE_URL}icon-512.png`,
    telephone: `+${site.whatsapp}`,
    servesCuisine: ['Peruana', 'Comida casera'],
    hasMenu: `${SITE_URL}#menu`,
    priceRange: `S/ ${site.menuPrice} - S/ 30`,
    paymentAccepted: Object.values(site.wallets).map((w) => w.label).join(', '),
    currenciesAccepted: 'PEN',
    address: { '@type': 'PostalAddress', streetAddress: site.street, addressLocality: site.district, addressRegion: 'Lima', addressCountry: 'PE' },
    areaServed: { '@type': 'AdministrativeArea', name: `${site.district}, Lima, Perú` },
    openingHoursSpecification: {
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: site.openDays.map((d) => DAYS[d]),
      opens: hh(site.openHour),
      closes: hh(site.closeHour),
    },
    sameAs: [site.instagram],
  }
  const website = { '@type': 'WebSite', '@id': `${SITE_URL}#web`, url: SITE_URL, name: site.name, inLanguage: 'es-PE', publisher: { '@id': restaurant['@id'] } }
  return { '@context': 'https://schema.org', '@graph': [website, restaurant] }
}

// Resumen de la web para quien la abre sin JavaScript (algunos buscadores y lectores)
export const noscriptHtml = (site) => `
  <h1>${site.name}: menú del día a domicilio en ${site.district}</h1>
  <p>Menú casero del día con entrada, segundo y bebida, o arma tu plato eligiendo la proteína por gramos, el carbohidrato, los vegetales y el toque final. Delivery y recojo.</p>
  <p>${site.schedule}. ${site.address}, Lima.</p>
  <p>Para pedir en la web activa JavaScript, o escríbenos por <a href="https://wa.me/${site.whatsapp}">WhatsApp al ${site.whatsappLabel}</a>.</p>`
