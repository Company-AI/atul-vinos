# Por qué el sitio va lento desde el celular

El cliente avisó en diciembre de 2026: lento desde el teléfono, "como que no
carga las búsquedas", y bien desde la computadora. La sospecha inicial fue el
peso de las imágenes. **No era eso.**

## Lo que se midió

Teléfono emulado (iPhone, 4G, procesador 4× más lento) contra producción:

```
PESO TOTAL           393 KB
  javascript         184 KB
  fuentes            107 KB
  imágenes            41 KB
  css                 18 KB
```

41 KB de imágenes. La página es liviana; no hay nada que comprimir.

Tiempo de respuesta del servidor, tres intentos por ruta:

```
/                              863   835   838 ms
/vinos                         846   835   828 ms
/buscar                        810   819   812 ms   ← no hace nada
/buscar?q=malbec               866   879   848 ms
/vinos/alfil-vino-tinto-2024   813   805   791 ms
/box                           802   796   790 ms
```

Todas iguales, incluso `/buscar` sin búsqueda, que no consulta la base. Un
piso parejo de ~800 ms en rutas que hacen trabajos muy distintos no es la
aplicación: es un costo fijo anterior.

## La causa

```
latencia hasta el servidor     251 ms ida y vuelta

en qué se va cada pedido:
  conexión TCP                 257 ms   ← un viaje
  handshake TLS                520 ms   ← dos viajes más
  primer byte                  849 ms
```

El servidor está en **Seattle, Estados Unidos** (Contabo). Los clientes están
en Río Cuarto. Son unos 10.000 km.

**520 ms se van antes de que el pedido salga.** El servidor en sí tarda unos
330 ms. Y la página pide una veintena de archivos.

Eso explica los tres síntomas a la vez:

- **lento en el celular** — el móvil suma 50-150 ms propios, así que abrir la
  conexión se va a más de un segundo antes de ver nada;
- **bien en la computadora** — menos latencia y la conexión se reutiliza;
- **"no cargan las búsquedas"** — cada búsqueda es una navegación nueva que
  vuelve a pagar el viaje entero.

## Qué hacer, en orden

### 1. Cloudflare adelante (gratis, reversible)

Tiene nodo en Buenos Aires. El TLS termina ahí —unos 20 ms en vez de 520— y
los 370 KB de JavaScript, fuentes y CSS salen desde Argentina.

El HTML sigue viniendo de Seattle, así que la primera respuesta bajaría de
~850 a ~600 ms, no a 100. Mejora mucho, no lo arregla del todo.

Pasos:

1. Crear el sitio en Cloudflare y apuntar los nameservers del dominio.
2. Dejar los registros A de `atulvinos.com` y `www` con la nube **naranja**
   (proxy encendido).
3. SSL/TLS en modo **Full (strict)**. Caddy ya tiene certificado de Let's
   Encrypt, así que valida.
4. **Encender `DETRAS_DE_CLOUDFLARE=1`** en `.env.production`, o la IP de
   todos los visitantes pasa a ser la de Cloudflare y el contador de visitas
   los cuenta como una sola persona.
5. **Cerrar el origen**: el servidor tiene que dejar de aceptar conexiones que
   no vengan de Cloudflare. Si se puede entrar por la IP del servidor
   salteándolo, `cf-connecting-ip` vuelve a ser inventable y el límite de
   intentos se esquiva de nuevo. Cloudflare publica sus rangos en
   https://www.cloudflare.com/ips/ y se aplican con el firewall del VPS.

Cuidado con la renovación del certificado: Caddy usa Let's Encrypt y detrás
del proxy el desafío TLS-ALPN no funciona. El desafío HTTP sí, y Cloudflare lo
deja pasar, pero conviene mirar el log de Caddy en la primera renovación.

### 2. Mudar el servidor a Sudamérica

Es la cura de fondo: de 251 ms a 20-40 ms. Ahí sí el sitio se siente
instantáneo, también el HTML. Es una mudanza con su riesgo, pero las copias de
seguridad están andando y hay restauración probada.

## Cómo volver a medir

```bash
# latencia pura
ping -c 4 66.94.118.67

# en qué se va cada pedido
curl -s -o /dev/null -w "TCP %{time_connect}s  TLS %{time_appconnect}s  primer byte %{time_starttransfer}s\n" \
  https://www.atulvinos.com/

# servidor, por ruta
for u in / /vinos /buscar "/buscar?q=malbec"; do
  printf "%-20s" "$u"
  for i in 1 2 3; do curl -s -o /dev/null -w " %{time_starttransfer}s" "https://www.atulvinos.com$u"; done
  echo
done
```
