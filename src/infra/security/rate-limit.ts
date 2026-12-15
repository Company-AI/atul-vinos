/**
 * Rate limiting en memoria del proceso.
 *
 * Suficiente para una instancia; con varias réplicas hay que mover el contador
 * a Redis. La interface no cambia: solo se reemplaza el store.
 */

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();
const MAX_KEYS = 10_000;

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
};

export function rateLimit(
  key: string,
  options: { limit: number; windowSeconds: number },
): RateLimitResult {
  const now = Date.now();
  const windowMs = options.windowSeconds * 1000;

  // Limpieza perezosa para que el mapa no crezca sin control.
  if (buckets.size > MAX_KEYS) {
    for (const [k, bucket] of buckets) {
      if (bucket.resetAt < now) buckets.delete(k);
    }
  }

  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: options.limit - 1, retryAfterSeconds: 0 };
  }

  bucket.count += 1;
  if (bucket.count > options.limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil((bucket.resetAt - now) / 1000),
    };
  }

  return {
    allowed: true,
    remaining: options.limit - bucket.count,
    retryAfterSeconds: 0,
  };
}

/**
 * La IP de quien hace el pedido, para contar intentos por visitante.
 *
 * El detalle que importa: NINGUNA cabecera de IP es confiable por sí misma.
 * Las pone quien manda el pedido, y el servidor no tiene forma de distinguir
 * la que puso un proxy de la que inventó el cliente. Lo único confiable es
 * saber QUÉ proxy tenemos adelante y leer lo que ese proxy escribe.
 *
 * Por eso hay un interruptor:
 *
 *   DETRAS_DE_CLOUDFLARE=1  Cloudflare está adelante. Vale cf-connecting-ip,
 *                           que Cloudflare escribe él y pisa cualquier valor
 *                           que haya mandado el cliente.
 *
 *   sin esa variable        Sólo está Caddy. Se usa la ÚLTIMA entrada de
 *                           X-Forwarded-For, que es la que agregó Caddy con
 *                           la IP real de quien se conectó. La PRIMERA no
 *                           sirve: si el cliente manda "X-Forwarded-For:
 *                           1.2.3.4", Caddy le agrega la real detrás y queda
 *                           "1.2.3.4, <real>". Leer la primera es leer el
 *                           invento del cliente.
 *
 * Antes se leía cf-connecting-ip siempre, también sin Cloudflare adelante.
 * Probado contra el entorno local: tres pedidos del mismo cliente con tres
 * valores inventados daban tres visitantes distintos. Con eso se esquiva el
 * limite de intentos de ingreso, se infla el contador de visitas y se
 * falsean las IP de los registros de auditoría.
 *
 * AVISO para el día que se encienda Cloudflare: el origen tiene que dejar de
 * aceptar conexiones que no vengan de Cloudflare. Si se puede entrar por la
 * IP del servidor salteándolo, cf-connecting-ip vuelve a ser inventable y
 * este arreglo no sirve de nada.
 */
export function clientIp(headers: Headers): string {
  if (process.env.DETRAS_DE_CLOUDFLARE === "1") {
    const cf = headers.get("cf-connecting-ip")?.trim();
    if (cf) return cf;
  }

  const cadena = headers.get("x-forwarded-for");
  if (cadena) {
    const ultima = cadena.split(",").pop()?.trim();
    if (ultima) return ultima;
  }

  return headers.get("x-real-ip")?.trim() || "desconocida";
}
