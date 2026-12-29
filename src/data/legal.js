// Textos legales. Aprobados por el negocio (2026-12-02) y publicados como definitivos.
// [[texto]] marca lo que debe definir el negocio: se ve resaltado en la página.
// Al cambiar un texto, subir LEGAL_VERSION: cada pedido y cuenta guarda la versión que aceptó.
import { money, site } from '../config/site'

export const LEGAL_VERSION = '2026-12-28.2'

const data = site.legal
const pending = (value, label) => value || `[[${label}]]`
const operator = data.razonSocial ? ` es operado por ${data.razonSocial}` : '' // opcional: la titular pidió no mostrar su nombre
const ruc = pending(data.ruc, 'RUC')
const domicile = data.domicilio ? `, con domicilio en ${data.domicilio}` : '' // opcional: el cliente pidió omitirlo
const contact = pending(data.email, 'Correo de atención')

export const LEGAL_PAGES = {
  terminos: {
    title: 'Términos y Condiciones',
    intro: `Estas condiciones se aplican a los pedidos que haces en la web de ${site.name}, con cuenta o como invitado.`,
    sections: [
      { title: 'Quiénes somos', blocks: [
        `${site.name}${operator}, RUC ${ruc}${domicile}.`,
        `Para atención y consultas: ${contact} o WhatsApp ${site.whatsappLabel}.`,
      ] },
      { title: 'Qué vendemos', blocks: [
        'Menús del día con entrada, segundo y bebida incluida, platos que armas a tu gusto y otros productos publicados en la carta.',
        'La carta cambia según el día. Las fotos son referenciales y la disponibilidad puede variar.',
        'Si tienes una alergia o restricción alimentaria, avísanos antes de pedir. Escríbenos por WhatsApp y te diremos qué ingredientes lleva cada plato. Cocinamos en un mismo espacio, así que no podemos garantizar que un plato esté libre de trazas de un alérgeno.',
      ] },
      { title: 'Cómo se hace un pedido', blocks: [
        'Eliges tus productos, escoges delivery o recojo, completas tus datos y confirmas. Te mostramos un código para seguir tu pedido.',
        `Atendemos ${site.schedule}. Puedes pedir para hoy o para los días de atención de los próximos 7 días, mientras haya horarios disponibles. Si pides para varios días, cada día es un pedido aparte y los pagas juntos.`,
      ] },
      { title: 'Precios', blocks: [
        'Los precios están en soles y se muestran antes de confirmar. El total final incluye, si corresponde, el delivery. Los precios son finales: no se añade ningún impuesto al momento de pagar.',
      ] },
      { title: 'Delivery y recojo', blocks: [
        `El delivery cuesta ${money(site.deliveryFee)} y es gratis en pedidos desde ${money(site.freeDeliveryFrom)}. Si pides para varios días, se calcula por cada día.`,
        'Revisa que tu dirección y celular estén correctos. El reparto lo hace nuestro equipo. Si tu dirección está fuera de nuestra zona, te avisaremos por WhatsApp y podrás recoger el pedido o recibir la devolución de tu pago. Procuramos entregar en el horario que elijas, aunque puede variar por el tráfico o la demanda. Si nadie recibe el pedido, intentaremos comunicarnos contigo; si no es posible, no se devuelve el pago porque la comida ya está preparada.',
        `El recojo es en: ${site.address}.`,
      ] },
      { title: 'Pagos', blocks: [
        'Con Yape o Plin, pagas con el QR que te mostramos y envías la captura por WhatsApp. Preparamos tu pedido cuando confirmamos el pago.',
      ] },
      { title: 'Cupones de menú gratis', blocks: [
        'Algunas personas reciben de nosotros un cupón para un menú del día gratis. Se usa una sola vez, al pagar en la web con tu cuenta, y es uno por persona. Cubre un menú con su entrada, segundo y bebida; no incluye el delivery ni otros productos.',
        'Vale hasta la fecha que te indicamos y puede haber un máximo de menús gratis por día. No se cambia por dinero. Si cancelamos tu pedido, puedes volver a usarlo mientras siga vigente.',
      ] },
      { title: 'Cancelaciones, cambios y reembolsos', blocks: [
        'Puedes cancelar o cambiar tu pedido escribiéndonos por WhatsApp antes de que empecemos a prepararlo. En ese caso te devolvemos lo pagado. Una vez en preparación, ya no se puede cancelar ni cambiar.',
        'Si tu pedido llega incompleto, equivocado o en mal estado, avísanos por WhatsApp el mismo día, apenas lo recibas, con una foto. Según el caso, reponemos el producto o te devolvemos el dinero.',
        'Si no podemos atender tu pedido, te devolvemos todo lo pagado.',
        'Las devoluciones se hacen por Yape o Plin en un plazo máximo de 3 días hábiles. Esto no limita los derechos que te da la ley como consumidor.',
      ] },
      { title: 'Comprobantes de pago', blocks: [
        'Emitimos boleta de venta por tu compra. Te la entregamos con el pedido o te la enviamos por WhatsApp. No emitimos facturas.',
      ] },
      { title: 'Tu cuenta', blocks: [
        'Crear una cuenta es opcional. Cuida tu contraseña y mantén tus datos actualizados. Puedes pedir que eliminemos tu cuenta escribiéndonos.',
      ] },
      { title: 'Reclamos', blocks: [
        'Puedes presentar un reclamo o una queja en nuestro Libro de Reclamaciones virtual, enlazado al pie de esta página. Te enviamos una copia de la hoja a tu correo y te respondemos en un plazo máximo de 15 días hábiles.',
      ] },
      { title: 'Cambios y ley aplicable', blocks: [
        'Podemos actualizar estas condiciones. Cada pedido se rige por la versión aceptada al hacerlo.',
        'Se aplican las leyes del Perú, incluido el Código de Protección y Defensa del Consumidor.',
      ] },
    ],
  },
  privacidad: {
    title: 'Política de Privacidad',
    intro: 'Aquí te contamos qué datos personales usamos, para qué y cómo puedes ejercer tus derechos, según la Ley N.° 29733 y su reglamento.',
    sections: [
      { title: 'Responsable de tus datos', blocks: [
        `${data.razonSocial || site.name}, RUC ${ruc}${domicile}. Contacto: ${contact}.`,
        ...(data.bancoDatos ? [`Banco de datos de clientes: ${data.bancoDatos}.`] : []),
      ] },
      { title: 'Qué datos usamos', blocks: [
        { list: [
          'Para tu pedido: nombre, celular, dirección, referencia, indicaciones y, si la marcas, tu ubicación en el mapa.',
          'Si creas una cuenta: correo, nombre, celular, dirección guardada e historial de pedidos. Tu contraseña se guarda cifrada y nosotros no podemos verla.',
          'Del pedido: productos, montos, medio de pago, estado y fechas.',
          'Si pagas con Yape o Plin: la captura que nos envías por WhatsApp.',
          'Si activas los avisos del pedido: la dirección técnica que genera tu navegador para enviarte notificaciones. La borramos cuando tu pedido termina.',
        ] },
      ] },
      { title: 'Para qué los usamos', blocks: [
        { list: [
          'Preparar, entregar y cobrar tu pedido, y avisarte cómo va, también con notificaciones si las activas.',
          'Atender tus consultas y reclamos.',
          'Administrar tu cuenta y mostrarte tus pedidos anteriores.',
          'Cumplir obligaciones legales y contables.',
          'Enviarte promociones por correo, solo si marcaste esa casilla.',
        ] },
      ] },
      { title: 'Tu consentimiento', blocks: [
        'Al marcar la casilla aceptas el uso de tus datos para atender tu pedido o crear tu cuenta. Sin esos datos no podemos procesarlo. Guardamos la fecha y la versión que aceptaste.',
        'Recibir promociones es opcional y no afecta tus pedidos. Puedes quitar ese permiso en Mi cuenta o escribiéndonos.',
      ] },
      { title: 'Con quién los compartimos', blocks: [
        'No vendemos tus datos. El reparto lo hace nuestro propio equipo. Solo comparten tus datos los proveedores que necesitamos para operar:',
        { list: [
          'Supabase: base de datos y cuentas.',
          'Vercel: alojamiento de la web.',
          'Resend: envío de correos, cuando esté activo.',
          'Photon y OpenStreetMap: búsqueda de direcciones y mapa, cuando escribes tu dirección o usas tu ubicación.',
          'WhatsApp: si decides escribirnos por ese medio.',
          'El servicio de notificaciones de tu navegador (por ejemplo Google o Apple): si activas los avisos del pedido.',
        ] },
        'Algunos de estos proveedores tienen sus servidores fuera del Perú. Al usar la web, tus datos pueden almacenarse en servidores de nuestros proveedores fuera del país.',
      ] },
      { title: 'Cuánto tiempo los guardamos', blocks: [
        'Los datos de pedidos se guardan 5 años por obligaciones contables. Los datos de tu cuenta, hasta que pidas eliminarla.',
      ] },
      { title: 'Tus derechos', blocks: [
        `Puedes pedir acceso, rectificación, cancelación u oposición al uso de tus datos, y retirar tu consentimiento, escribiendo a ${contact} con tu nombre y tu pedido. Respondemos en los plazos que fija la ley.`,
        'Si no estás conforme con la atención, puedes acudir a la Autoridad Nacional de Protección de Datos Personales.',
      ] },
      { title: 'Seguridad y datos en tu navegador', blocks: [
        'La web usa conexión cifrada y el acceso al panel está restringido a administradores.',
        'Tu navegador guarda tu carrito y tu sesión para que no los pierdas y, hasta un día después de la entrega, el código de tu último pedido con los últimos 4 dígitos de tu celular, para que puedas ver cómo va. No usamos herramientas de publicidad ni de medición de visitas.',
      ] },
      { title: 'Menores de edad', blocks: [
        'La web está dirigida a mayores de 18 años. Los menores deben pedir con autorización de sus padres o tutores.',
      ] },
      { title: 'Cambios', blocks: [
        'Podemos actualizar esta política. Publicaremos aquí la versión vigente y su fecha.',
      ] },
    ],
  },
}
