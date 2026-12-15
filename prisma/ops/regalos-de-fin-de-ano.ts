/**
 * Pone —o saca— el slide de regalos empresariales y de fin de año.
 *
 * Lo pidió el cliente para diciembre. Es una campaña con fecha de
 * vencimiento, así que el script hace las dos cosas: ponerlo y sacarlo. En
 * enero se corre con el argumento "sacar" y la home vuelve a sus dos slides, sin
 * tocar código ni esperar un deploy.
 *
 * Va primero en el carrusel: en diciembre es lo que más interesa mostrar, y
 * el carrusel gira cada cuatro segundos, así que los otros dos se ven igual.
 *
 * Lo que promete el slide existe, y eso se verificó antes de escribirlo:
 *
 *   - "espumantes" → hay seis cargados (/vinos?tipo=ESPUMANTE).
 *   - "champagne" NO se nombra, aunque el cliente lo mencionó: la búsqueda
 *     no devuelve nada y mandaríamos gente a una pantalla vacía.
 *   - "Envío gratis en Río Cuarto y despachamos a todo el país" va con la
 *     coma implícita a propósito: el envío gratis es SÓLO en Río Cuarto, y a
 *     todo el país se despacha, no se regala. Afuera es gratis recién a
 *     partir de un monto, que la página de Envíos dice. Prometer envío gratis
 *     a todo el país sería mentir en la pantalla más visible del sitio.
 *   - el botón NO va a /box, que sigue diciendo "Todavía no hay box". Va a
 *     /contacto, que además es como se vende un regalo empresarial: por
 *     cantidad y con presupuesto.
 *
 * Es idempotente: la segunda corrida no encuentra nada que hacer.
 *
 *   npx tsx prisma/ops/regalos-de-fin-de-ano.ts
 *   npx tsx prisma/ops/regalos-de-fin-de-ano.ts sacar
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

/** La volanta identifica al slide: por eso se busca y se borra por ella. */
const VOLANTA = "Regalos empresariales";

const SLIDE = {
  eyebrow: VOLANTA,
  title: "Regalos de fin de año.",
  titleAccent: "Listos para entregar.",
  subtitle:
    "Cajas de una, dos o tres botellas, con tintos o espumantes y su tarjeta. Envío gratis en Río Cuarto y despachamos a todo el país.",
  ctaPrimary: { label: "Pedí tu presupuesto", href: "" }, // se completa abajo
  ctaSecondary: { label: "Ver la selección", href: "/vinos" },
  media: {
    imageUrl: "/media/hero/regalos-fin-de-ano.webp",
    imageAlt: "Cajas de regalo de Atul con botellas y una tarjeta de la marca",
    videoDesktopUrl: "",
    videoMobileUrl: "",
    posterUrl: "/media/hero/regalos-fin-de-ano.webp",
  },
};

/**
 * El enlace de WhatsApp, con el mensaje ya escrito.
 *
 * El número sale de la configuración del sitio y no de acá: es el mismo que
 * usan el pie y el botón flotante, y tenerlo en dos lugares es tenerlo mal en
 * uno el día que cambie.
 */
async function enlaceDeWhatsapp() {
  const fila = await prisma.setting.findFirst({ where: { key: "company" } });
  const company = (fila?.value ?? {}) as { whatsapp?: string };
  const numero = (company.whatsapp ?? "").replace(/\D/g, "");
  if (!numero) throw new Error("No hay número de WhatsApp en la configuración.");
  const texto = encodeURIComponent("Hola! Quiero un presupuesto para regalos empresariales.");
  return `https://wa.me/${numero}?text=${texto}`;
}

async function main() {
  /*
    "sacar" como argumento, igual que cupon-de-bienvenida.ts: el workflow
    ejecuta `npx tsx <script>` y una variable de entorno adelante quedaría
    como si fuera el nombre del archivo.
  */
  const accion = (process.argv[2] ?? process.env.REGALOS ?? "poner").toLowerCase();
  const encender = accion !== "sacar" && accion !== "off";
  if (encender) {
    SLIDE.ctaPrimary.href = await enlaceDeWhatsapp();
    console.log(`regalos: el botón va a ${SLIDE.ctaPrimary.href.split("?")[0]}`);
  }

  const fila = await prisma.cmsSection.findUnique({ where: { key: "home.hero" } });
  if (!fila) {
    console.log("home.hero: no existe, se saltea");
    return;
  }

  const data = structuredClone(fila.data) as Record<string, unknown>;
  const slides = (data.slides ?? []) as Record<string, unknown>[];
  const i = slides.findIndex((s) => String(s.eyebrow ?? "") === VOLANTA);

  if (encender) {
    if (i === 0) {
      /*
        Ya estaba primero, pero el contenido puede haber cambiado —el enlace
        de WhatsApp, por ejemplo—. Se compara y se pisa solo si difiere, para
        que la corrida siga siendo silenciosa cuando no hay nada que hacer.
      */
      if (JSON.stringify(slides[0]) === JSON.stringify(SLIDE)) {
        console.log("regalos: ya estaba primero y igual, sin cambios");
        return;
      }
      slides[0] = SLIDE;
      console.log("regalos: ya estaba primero, se actualizó el contenido");
    } else {
      if (i > 0) slides.splice(i, 1); // estaba, pero no primero
      slides.unshift(SLIDE);
      console.log(i > 0 ? "regalos: movido al principio" : "regalos: agregado al principio");
    }
  } else {
    if (i < 0) {
      console.log("regalos: no estaba, nada que sacar");
      return;
    }
    slides.splice(i, 1);
    console.log("regalos: sacado del carrusel");
  }

  await prisma.cmsSection.update({
    where: { key: "home.hero" },
    data: { data: { ...data, slides } as object, updatedBy: "ops/regalos" },
  });
  console.log(`home.hero: quedan ${slides.length} slides`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
