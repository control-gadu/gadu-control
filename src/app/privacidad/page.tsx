import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";
import { LEGAL_ACTUALIZADO, PROVEEDORES, TITULAR } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Aviso de privacidad — GADU Control",
  description:
    "Qué datos trata GADU Control, para qué, quién accede, cómo se almacenan y cómo ejercer tus derechos.",
};

export default function PrivacidadPage() {
  return (
    <LegalPage
      eyebrow="Legal"
      titulo="Aviso de privacidad"
      actualizado={LEGAL_ACTUALIZADO}
      intro={
        <p>
          Este aviso explica cómo <strong>{TITULAR.producto}</strong>, operada
          por {TITULAR.nombre}, trata los datos de las cuentas, de los negocios,
          de sus clientes y de las personas que usan el catálogo público.
        </p>
      }
      secciones={[
        {
          titulo: "Responsable y alcance",
          parrafos: [
            `Responsable: ${TITULAR.nombre}. CUIL: ${TITULAR.cuil}. Domicilio: ${TITULAR.domicilio}. Contacto: ${TITULAR.email}. Instagram: ${TITULAR.instagram}.`,
            "Este aviso aplica al sitio, a la aplicación web progresiva (PWA) y al catálogo público de GADU Control, incluida su versión instalable y su funcionamiento sin conexión.",
          ],
        },
        {
          titulo: "Datos que tratamos",
          parrafos: [
            "Datos de la cuenta y del equipo: email y nombre de la cuenta de Google, rol, negocio, invitaciones, estado de la membresía, configuración y versión legal publicada.",
            "Datos del negocio: nombre, teléfono, logo, Instagram, textos de envío, catálogo, precios, stock, combos, ofertas, cuotas y configuraciones.",
            "Datos operativos: clientes (nombre, teléfono, dirección y notas), ventas, cuotas, pagos, cierres de caja, gastos, proveedores, presupuestos y comprobantes.",
            "Datos de la suscripción: plan, estado, vencimiento, saldo prepago, cupones y comprobantes de transferencia.",
            "Datos del catálogo público: favoritos agregados, búsquedas sin resultado, votos en sondeos, reacciones de testeo y mensajes privados de hasta 140 caracteres.",
            "Datos de soporte: solicitudes, código de un solo uso, impersonaciones y registros de auditoría.",
            "Datos del portal de soporte y de la carga de catálogo: nombre, email o WhatsApp de contacto, modalidad, cantidad estimada, comentarios y estado del ticket.",
            "Datos técnicos: registros de error y seguridad, dirección IP, entorno, navegador/sistema operativo, URL limpia y metadatos de infraestructura de los proveedores, incluido el monitoreo técnico de Sentry.",
          ],
        },
        {
          titulo: "Para qué y con qué base",
          parrafos: [
            "Usamos los datos para ejecutar el contrato de uso, prestar el servicio, gestionar la cuenta y la suscripción, sincronizar la libreta, dar soporte, mantener la seguridad y prevenir abuso.",
            "Los datos de clientes cargados por un negocio se tratan por instrucción de ese negocio, que es responsable de su propio tratamiento y de informar a sus clientes. La plataforma actúa como proveedor técnico.",
            "No vendemos datos personales ni los usamos para publicidad de terceros. No pedimos datos sensibles por diseño; evitá cargarlos innecesariamente.",
          ],
        },
        {
          titulo: "Catálogo público, claves seudónimas y mensajes",
          parrafos: [
            "El visitante puede usar el catálogo sin cuenta. Para evitar votos o reacciones repetidas usamos una clave aleatoria guardada en su dispositivo; no es una cuenta ni un documento de identidad.",
            "Los favoritos y las búsquedas sin resultado se usan de forma agregada para métricas del negocio. Las búsquedas pueden incluir el término escrito y no se asocian a una cuenta.",
            "Los mensajes de testeo son privados para la dueña del negocio y el soporte autorizado; no se publican. No envíes datos sensibles por ese canal. La plataforma no convierte esos mensajes en contenido público.",
          ],
        },
        {
          titulo: "Proveedores y transferencias",
          parrafos: [
            `${PROVEEDORES.supabase} presta autenticación, base de datos, almacenamiento y funciones; ${PROVEEDORES.vercel} presta el alojamiento; ${PROVEEDORES.sentry} presta el monitoreo técnico de errores y estabilidad. Google interviene en el ingreso con OAuth y WhatsApp sólo cuando el usuario decide compartir un comprobante.`,
            "Estos proveedores pueden procesar datos fuera de la Argentina. Sus condiciones y medidas de seguridad forman parte de la infraestructura contratada. No hay cookies publicitarias ni analítica comercial de terceros; el monitoreo técnico de errores se describe en la sección siguiente.",
          ],
        },
        {
          titulo: "Monitoreo técnico de errores (Sentry)",
          parrafos: [
            "Para detectar, diagnosticar y corregir errores técnicos y mantener la estabilidad usamos Sentry (Functional Software, Inc.) como encargado/proveedor de infraestructura. La configuración usa `sendDefaultPii: false` y no asocia el evento a una cuenta: se elimina el objeto `user` y se sanitizan tokens, credenciales, cookies, cabeceras de autorización, datos de formularios y parámetros sensibles antes del envío. Tampoco se muestrean trazas de rendimiento (`tracesSampleRate: 0`).",
            "Los eventos que puede recibir Sentry se limitan a metadatos técnicos de diagnóstico: tipo y mensaje de error, breadcrumbs técnicos, entorno, navegador y sistema operativo, URL limpia e información de red de la conexión, como la IP de origen. No se usan para publicidad, perfilado comercial ni decisiones automatizadas sobre las personas.",
            "El SDK no tiene como finalidad enviar el contenido funcional de la libreta (clientes, ventas, cuotas o pagos) ni el texto completo de formularios; la sanitización se aplica en `beforeSend` y `beforeBreadcrumb` y filtra las claves sensibles antes de que el evento salga de la aplicación.",
          ],
        },
        {
          titulo: "Conservación y eliminación",
          parrafos: [
            "Conservamos los datos mientras la cuenta esté activa y durante el tiempo necesario para obligaciones legales, respaldos y resolución de controversias.",
            "El acceso offline cacheado se conserva hasta 7 días. La copia local en IndexedDB no se borra automáticamente al cerrar sesión: se elimina con “Borrar datos del dispositivo” o limpiando los datos del navegador.",
            "La baja se solicita por correo a " +
              TITULAR.email +
              ". No hay un borrado automático de todos los datos locales: la copia del dispositivo se elimina con “Borrar datos del dispositivo” o limpiando los datos del navegador.",
            "La eliminación de la cuenta puede no borrar de inmediato copias de respaldo o registros que deban conservarse por obligaciones legales.",
          ],
        },
        {
          titulo: "Seguridad",
          parrafos: [
            "Aplicamos HTTPS, autenticación de Supabase, separación por negocio mediante RLS, roles, segundo factor para el superadmin y auditoría de soporte. Ningún sistema es infalible; si detectás un incidente, escribinos de inmediato.",
            "El soporte se presta con aprobación de la dueña, código de un solo uso, límite de 15 minutos y auditoría. Hoy el acceso es solo de escritura; el modo de solo lectura todavía no está habilitado. Al terminar, la sesión asistida se cierra y el superadmin debe autenticarse de nuevo. No guardamos tokens de retorno del superadmin en el navegador de la cuenta asistida.",
            "No usamos cifrado de extremo a extremo. La copia local en IndexedDB no está cifrada. El acceso cacheado para abrir sin conexión se conserva hasta 7 días. La Bóveda de Contabilidad usa PIN y, opcionalmente, biometría local como control de acceso, no como cifrado de la base. Protegé el dispositivo y la cuenta.",
          ],
        },
        {
          titulo: "Acceso de soporte",
          parrafos: [
            "El superadmin no accede de forma permanente a la contabilidad. Puede abrir una sesión temporal sólo con una solicitud aprobada por la dueña, un código de un solo uso, un límite de 15 minutos y un registro de auditoría.",
            "La dueña puede revisar esos accesos en “Registro de Accesos”. El acceso de soporte no implica venta ni cesión de datos. Al cerrar el soporte se cierra la sesión asistida y el superadmin debe reautenticarse.",
          ],
        },
        {
          titulo: "Derechos de las personas",
          parrafos: [
            `Conforme a la Ley 25.326 de Protección de los Datos Personales, podés solicitar acceso, rectificación, actualización o supresión escribiendo a ${TITULAR.email}.`,
            "Si sos cliente de un negocio, dirigí la solicitud a ese negocio, que es responsable de tus datos. También podés acudir a la autoridad de control competente.",
          ],
        },
        {
          titulo: "Menores y cambios",
          parrafos: [
            "El servicio está dirigido a personas mayores de 18 años o con capacidad legal para contratar. No está destinado a menores.",
            "Podemos actualizar este aviso para reflejar cambios legales o técnicos. La versión vigente quedará publicada con su fecha.",
          ],
        },
        {
          titulo: "Contacto",
          parrafos: [
            <>
              Consultas de privacidad:{" "}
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
