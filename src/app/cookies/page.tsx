import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";
import { LEGAL_ACTUALIZADO, TITULAR } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Cookies y almacenamiento local — GADU Control",
  description:
    "Cookies de sesión, almacenamiento local, IndexedDB y caché de la PWA de GADU Control, y cómo gestionarlos.",
};

export default function CookiesPage() {
  return (
    <LegalPage
      eyebrow="Legal"
      titulo="Política de cookies y almacenamiento local"
      actualizado={LEGAL_ACTUALIZADO}
      intro={
        <p>
          GADU Control no usa cookies publicitarias, de perfilado ni
          analítica comercial de terceros. Usa cookies estrictamente necesarias
          para la sesión de Supabase y almacenamiento del navegador para
          funcionar sin conexión, recordar preferencias y evitar abusos. El
          monitoreo técnico de errores de Sentry no crea perfiles de seguimiento
          comercial. Los embeds de YouTube o Google Maps pueden generar requests
          a esos servicios cuando el usuario interactúa con ellos.
        </p>
      }
      secciones={[
        {
          titulo: "Cookies de sesión",
          parrafos: [
            "Supabase Auth usa cookies de sesión con nombres del tipo sb-*-auth-token para mantener el ingreso con Google. Sin estas cookies no se puede acceder a la libreta. Su duración y renovación las gestiona Supabase.",
            "No usamos cookies de publicidad, remarketing ni analítica de terceros. Tampoco mostramos un banner de consentimiento para cookies estrictamente necesarias porque no hay cookies opcionales de ese tipo.",
          ],
        },
        {
          titulo: "Monitoreo técnico de errores",
          parrafos: [
            "Usamos Sentry (Functional Software, Inc.) para detectar y diagnosticar fallos técnicos y cuidar la estabilidad de la aplicación. No es una herramienta de publicidad, remarketing ni perfilado comercial, y no crea cookies de seguimiento comercial: solo registra eventos técnicos de error mientras la aplicación está en uso.",
            "La configuración usa `sendDefaultPii: false` y sanitiza tokens, credenciales, cookies, cabeceras de autorización, datos de formularios y parámetros sensibles antes del envío. Puede recibir metadatos técnicos como la IP de origen para la entrega y seguridad del servicio; no se usan para perfilado.",
            "No usamos Sentry para medir audiencia, atribuir ventas ni reconstruir la navegación comercial de una persona.",
          ],
        },
        {
          titulo: "Almacenamiento local y de sesión",
          parrafos: [
            "Guardamos datos en localStorage para recordar el tema, la cuenta activa, favoritos, intereses, claves aleatorias de anti-abuso y preferencias del panel. En sessionStorage guardamos el carrito del catálogo por pestaña, marcas temporales de sincronización y desbloqueo, y la metadata del banner de soporte; no guardamos tokens de retorno del superadmin.",
            "El acceso cacheado para abrir sin conexión se conserva hasta 7 días. La copia operativa vive en IndexedDB y no está cifrada.",
            <div key="tabla" className="overflow-x-auto">
              <table className="w-full min-w-[620px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-line text-ink-3">
                    <th className="py-2 pr-3 font-semibold">Categoría</th>
                    <th className="py-2 pr-3 font-semibold">Ejemplos</th>
                    <th className="py-2 pr-3 font-semibold">Finalidad</th>
                    <th className="py-2 font-semibold">Persistencia</th>
                  </tr>
                </thead>
                <tbody className="align-top">
                  <tr className="border-b border-line/60">
                    <td className="py-2 pr-3 font-medium text-ink">Sesión</td>
                    <td className="py-2 pr-3">Cookies sb-*-auth-token</td>
                    <td className="py-2 pr-3">Mantener el ingreso con Google</td>
                    <td className="py-2">Sesión / expiración de Supabase</td>
                  </tr>
                  <tr className="border-b border-line/60">
                    <td className="py-2 pr-3 font-medium text-ink">Preferencias</td>
                    <td className="py-2 pr-3">cc-tema, cc-tema-color, pm.sa.*</td>
                    <td className="py-2 pr-3">Tema y panel</td>
                    <td className="py-2">Hasta borrar datos</td>
                  </tr>
                  <tr className="border-b border-line/60">
                    <td className="py-2 pr-3 font-medium text-ink">Cuenta y dispositivo</td>
                    <td className="py-2 pr-3">pm.usuario.activo, pm.guest.claimed.by</td>
                    <td className="py-2 pr-3">Separar cuentas y migrar datos locales</td>
                    <td className="py-2">Hasta borrar datos</td>
                  </tr>
                  <tr className="border-b border-line/60">
                    <td className="py-2 pr-3 font-medium text-ink">Catálogo</td>
                    <td className="py-2 pr-3">favoritos, intereses, búsquedas, contador</td>
                    <td className="py-2 pr-3">Recordar intereses y métricas agregadas</td>
                    <td className="py-2">Hasta borrar datos</td>
                  </tr>
                  <tr className="border-b border-line/60">
                    <td className="py-2 pr-3 font-medium text-ink">Anti-abuso</td>
                    <td className="py-2 pr-3">pm:sondeo:dispositivo, pm:testeo:dispositivo</td>
                    <td className="py-2 pr-3">Evitar votos o reacciones repetidas</td>
                    <td className="py-2">Hasta borrar datos</td>
                  </tr>
                  <tr className="border-b border-line/60">
                    <td className="py-2 pr-3 font-medium text-ink">Carrito</td>
                    <td className="py-2 pr-3">pm:catalogo:carrito:&lt;negocio&gt;</td>
                    <td className="py-2 pr-3">Conservar la consulta por pestaña</td>
                    <td className="py-2">Hasta cerrar la pestaña</td>
                  </tr>
                  <tr className="border-b border-line/60">
                    <td className="py-2 pr-3 font-medium text-ink">Bóveda</td>
                    <td className="py-2 pr-3">pm.boveda.credential.*, pm.boveda.unlocked.*</td>
                    <td className="py-2 pr-3">Desbloqueo local con PIN/biometría</td>
                    <td className="py-2">Credencial persistente; sesión temporal</td>
                  </tr>
                  <tr className="border-b border-line/60">
                    <td className="py-2 pr-3 font-medium text-ink">Soporte</td>
                    <td className="py-2 pr-3">pm.soporte.sesion</td>
                    <td className="py-2 pr-3">
                      Recordar el banner de soporte. Solo metadata: no guarda
                      access/refresh tokens.
                    </td>
                    <td className="py-2">SessionStorage; se borra al cerrar sesión o expirar</td>
                  </tr>
                  <tr className="border-b border-line/60">
                    <td className="py-2 pr-3 font-medium text-ink">Acceso offline</td>
                    <td className="py-2 pr-3">cache de acceso en settings</td>
                    <td className="py-2 pr-3">
                      Abrir la libreta sin red con el último rol/negocio validado
                    </td>
                    <td className="py-2">Hasta 7 días</td>
                  </tr>
                  <tr>
                    <td className="py-2 pr-3 font-medium text-ink">Offline</td>
                    <td className="py-2 pr-3">IndexedDB y Cache Storage</td>
                    <td className="py-2 pr-3">Funcionar sin conexión y cargar el shell</td>
                    <td className="py-2">Hasta borrar datos o caché</td>
                  </tr>
                </tbody>
              </table>
            </div>,
            "El banner de soporte solo conserva metadata (identificador de impersonación, cuenta objetivo, vencimiento y tipo de acceso). No guarda access/refresh tokens del superadmin. Al cerrar el soporte se cierra la sesión asistida y el superadmin debe reautenticarse.",
          ],
        },
        {
          titulo: "IndexedDB y PWA",
          parrafos: [
            "La libreta se guarda en IndexedDB, en una base separada por cuenta. Incluye clientes, productos, ventas, cuotas, pagos, cierres de caja, gastos, cola de sincronización y preferencias.",
            "El Service Worker guarda el shell de la app y recursos estáticos para que pueda abrirse sin conexión. No guarda una copia separada de la contabilidad: los datos operativos viven en IndexedDB.",
          ],
        },
        {
          titulo: "Cómo gestionar o borrar estos datos",
          parrafos: [
            "Podés borrar los datos del sitio desde la configuración del navegador. Eso elimina IndexedDB, localStorage, sessionStorage y las cachés de la PWA; la copia en Supabase, si existe, se recupera al iniciar sesión.",
            "Dentro de Administración, “Borrar datos del dispositivo” vacía las tablas principales de IndexedDB, pero conserva las preferencias y el perfil local y no borra el localStorage, las cookies ni las cachés del Service Worker.",
            "Cerrar sesión no borra automáticamente IndexedDB, favoritos, intereses, tema, carrito ni todas las claves de testeo o sondeo. Si compartís el dispositivo, usá “Borrar datos del dispositivo” o limpiá los datos del navegador.",
          ],
        },
        {
          titulo: "Terceros y cambios",
          parrafos: [
            "Google y WhatsApp son servicios externos: sus cookies y tratamientos se rigen por sus propias políticas cuando el usuario interactúa con ellos. No controlamos esas cookies.",
            "Sentry (Functional Software, Inc.) recibe eventos técnicos de error para el monitoreo descrito arriba; no se usa para publicidad ni perfilado comercial.",
            "Los videos usan YouTube en modo `youtube-nocookie` y los mapas se abren en Google Maps; al reproducir un video o cargar un mapa pueden generarse requests a esos servicios. No los usamos para publicidad ni perfilado propio.",
            "Si en el futuro incorporamos analítica o publicidad, pediremos el consentimiento que corresponda y actualizaremos esta política con su fecha.",
          ],
        },
        {
          titulo: "Contacto",
          parrafos: [
            <>
              Consultas sobre cookies y almacenamiento:{" "}
              <a
                className="font-medium text-accent hover:underline"
                href={`mailto:${TITULAR.email}`}
              >
                {TITULAR.email}
              </a>
              .
            </>,
            `${TITULAR.nombre} — ${TITULAR.domicilio} — CUIL ${TITULAR.cuil}.`,
          ],
        },
      ]}
    />
  );
}
