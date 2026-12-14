import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/legal/legal-page";
import { LEGAL_ACTUALIZADO, PROVEEDORES, TITULAR } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Aviso legal — GADU Control",
  description:
    "Identificación del responsable, condiciones generales, propiedad intelectual y contacto de GADU Control.",
};

export default function AvisoLegalPage() {
  return (
    <LegalPage
      eyebrow="Legal"
      titulo="Aviso legal"
      actualizado={LEGAL_ACTUALIZADO}
      intro={
        <p>
          Este aviso identifica al responsable de <strong>{TITULAR.producto}</strong>{" "}
          y regula las condiciones generales de acceso al sitio, la PWA y el
          catálogo público. El tratamiento de datos y el almacenamiento se
          detallan en el{" "}
          <Link href="/privacidad" className="font-medium text-accent hover:underline">
            Aviso de Privacidad
          </Link>{" "}
          y en la{" "}
          <Link href="/cookies" className="font-medium text-accent hover:underline">
            Política de Cookies
          </Link>
          .
        </p>
      }
      secciones={[
        {
          titulo: "Titular del servicio",
          parrafos: [
            `Titular: ${TITULAR.nombre}. CUIL: ${TITULAR.cuil}. Domicilio: ${TITULAR.domicilio}. País: ${TITULAR.pais}.`,
            <>
              Contacto:{" "}
              <a
                className="font-medium text-accent hover:underline"
                href={`mailto:${TITULAR.email}`}
              >
                {TITULAR.email}
              </a>{" "}
              · Instagram:{" "}
              <a
                className="font-medium text-accent hover:underline"
                href={TITULAR.instagramUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                {TITULAR.instagram}
              </a>
              .
            </>,
            `Infraestructura: ${PROVEEDORES.supabase} (autenticación, base de datos, almacenamiento y funciones), ${PROVEEDORES.vercel} (alojamiento) y ${PROVEEDORES.sentry} (monitoreo técnico de errores y estabilidad).`,
          ],
        },
        {
          titulo: "Objeto y acceso",
          parrafos: [
            "Este aviso aplica al sitio y a la aplicación web progresiva (PWA) de GADU Control, incluida su versión instalable, su funcionamiento sin conexión y su catálogo público.",
            "El catálogo puede consultarse sin cuenta. Las funciones de libreta, gestión, suscripción y equipo requieren una cuenta de Google autorizada. El acceso a datos de un negocio se rige por los roles y por los Términos y Condiciones.",
          ],
        },
        {
          titulo: "Propiedad intelectual",
          parrafos: [
            "El software, la marca, los textos, las ilustraciones y el diseño de la App pertenecen a su titular o se usan con licencia. No se concede ningún derecho sobre ellos más allá del uso normal del servicio.",
            "Los datos que carga cada negocio siguen siendo de ese negocio. La plataforma sólo recibe el permiso técnico necesario para almacenarlos, sincronizarlos y mostrarlos según las funciones contratadas.",
          ],
        },
        {
          titulo: "Servicios de terceros y enlaces",
          parrafos: [
            "La App puede abrir enlaces a Google, WhatsApp u otros servicios. No controlamos su contenido, disponibilidad ni políticas; el uso de esos servicios se rige por sus propios términos.",
          ],
        },
        {
          titulo: "Monitoreo técnico y mantenimiento",
          parrafos: [
            "Para el mantenimiento preventivo, la seguridad y la continuidad del servicio usamos Sentry (Functional Software, Inc.) como proveedor de monitoreo técnico de errores. La configuración usa `sendDefaultPii: false` y sanitiza tokens, credenciales, cookies, cabeceras de autorización, datos de formularios y parámetros sensibles antes del envío.",
            "Pueden registrarse metadatos técnicos de diagnóstico —tipo y mensaje de error, breadcrumbs técnicos, entorno, navegador/SO, URL limpia e información de red como la IP—. No se usan para publicidad ni perfilado comercial.",
          ],
        },
        {
          titulo: "Soporte y acceso excepcional",
          parrafos: [
            "El superadmin no accede de forma permanente a la contabilidad de un negocio y requiere una sesión con segundo factor verificado para operar. El soporte sólo puede abrir una sesión temporal con aprobación de la dueña, código de un solo uso, límite de 15 minutos y registro de auditoría.",
            "Hoy el acceso de soporte es solo de escritura; el modo de solo lectura todavía no está habilitado. Al terminar, la sesión asistida se cierra y el superadmin debe autenticarse de nuevo. No se conservan tokens de retorno del superadmin en el navegador de la cuenta asistida.",
            "La dueña puede revisar esos accesos en “Registro de Accesos”. El acceso de soporte no implica venta, cesión ni uso comercial de los datos.",
          ],
        },
        {
          titulo: "Responsabilidad",
          parrafos: [
            "La información de este sitio es general y no constituye asesoramiento legal, contable, fiscal ni financiero personalizado. La App es una herramienta de gestión y no otorga créditos ni procesa pagos con tarjeta.",
            "En la máxima medida permitida por la ley, el titular no responde por daños indirectos, lucro cesante o pérdida de datos derivados de fallas de internet, del dispositivo, de servicios de terceros o de un uso indebido. No se limitan los derechos imperativos de los consumidores.",
          ],
        },
        {
          titulo: "Ley aplicable y jurisdicción",
          parrafos: [
            `Este aviso se rige por las leyes de ${TITULAR.pais}. Las controversias se someten a los tribunales competentes de ${TITULAR.jurisdiccion}, sin perjuicio de las normas de protección al consumidor.`,
          ],
        },
        {
          titulo: "Contacto",
          parrafos: [
            <>
              Consultas legales:{" "}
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
