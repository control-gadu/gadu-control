"use client";

import { useEffect, useState } from "react";

import {
  consultarConfiguracionCobro,
  type ConfiguracionCobro,
} from "@/lib/configuracionPlataformaNube";
import { datosDeCobro } from "@/lib/pagosInfo";

export interface ConfiguracionCobroCargada extends ConfiguracionCobro {
  /** `true` hasta que termina la lectura de la nube (o su fallback). */
  cargando: boolean;
}

function inicial(): ConfiguracionCobroCargada {
  return {
    ...datosDeCobro(),
    mensaje: null,
    fuente: "entorno",
    cargando: true,
  };
}

/**
 * Lee la configuración de cobro una vez por montaje. La caché compartida del
 * módulo hace que varios consumidores (modal, suscripción) no repitan la RPC.
 */
export function useConfiguracionCobro(): ConfiguracionCobroCargada {
  const [config, setConfig] = useState<ConfiguracionCobroCargada>(inicial);

  useEffect(() => {
    let activo = true;
    void consultarConfiguracionCobro()
      .then((valor) => {
        if (activo) setConfig({ ...valor, cargando: false });
      })
      .catch(() => {
        if (activo) setConfig((actual) => ({ ...actual, cargando: false }));
      });
    return () => {
      activo = false;
    };
  }, []);

  return config;
}
