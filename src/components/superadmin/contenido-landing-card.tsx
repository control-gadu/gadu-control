"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  LoaderCircle,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Youtube,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { VideoYouTube } from "@/components/contenido/video-youtube";
import {
  guardarVideosLanding,
  leerContenidoLandingAdmin,
  leerVideosLandingAdmin,
} from "@/lib/contenidoLandingNube";
import { analizarEnlaceYouTube, urlMiniaturaYouTube } from "@/lib/youtube";
import {
  agregarVideo,
  DESCRIPCION_VIDEO_MAX,
  MAX_VIDEOS_LANDING,
  moverVideo,
  quitarVideo,
  TITULO_VIDEO_MAX,
  videosCambiaron,
  type VideoLanding,
} from "@/lib/videosLanding";

/**
 * Editor de los videos de la landing (Superadmin, Fase 80).
 *
 * - Hasta 3 videos, con orden (↑/↓) y sin duplicados.
 * - Al pegar un link válido se pide el título real por `/api/youtube/oembed`
 *   (proxy server-side: YouTube oEmbed no manda CORS). Si falla o tarda, el
 *   título y la descripción se escriben a mano: nunca bloquea el guardado.
 * - Si la Fase 80 no está aplicada, se puede validar y previsualizar pero no
 *   persistir; se muestra el aviso y se cae al video único de la Fase 77.
 */
export function ContenidoLandingCard() {
  const { toast } = useToast();
  const [videos, setVideos] = useState<VideoLanding[]>([]);
  const [guardado, setGuardado] = useState<VideoLanding[]>([]);
  const [borrador, setBorrador] = useState({
    url: "",
    titulo: "",
    descripcion: "",
  });
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [buscandoTitulo, setBuscandoTitulo] = useState(false);
  const [sinSql, setSinSql] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [avisoOembed, setAvisoOembed] = useState<string | null>(null);

  /** Último videoId consultado a oEmbed (evita pedidos repetidos). */
  const ultimoPedido = useRef<string | null>(null);

  const analisisBorrador = analizarEnlaceYouTube(borrador.url);
  const duplicado = Boolean(
    analisisBorrador &&
      videos.some((video) => video.videoId === analisisBorrador.videoId),
  );
  const lleno = videos.length >= MAX_VIDEOS_LANDING;
  const cambios = videosCambiaron(videos, guardado);
  const ocupado = cargando || guardando;

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    const resultado = await leerVideosLandingAdmin();
    setCargando(false);

    if (resultado.ok) {
      setSinSql(false);
      setVideos(resultado.videos);
      setGuardado(resultado.videos);
      return;
    }

    setSinSql(Boolean(resultado.sinSql));
    if (!resultado.sinSql) {
      setError(resultado.error ?? "No pudimos leer los videos.");
      return;
    }

    // Fase 80 sin aplicar: mostramos el video único de la Fase 77 (si hay).
    const legado = await leerContenidoLandingAdmin();
    if (legado.ok && legado.contenido?.videoId) {
      const unico: VideoLanding[] = [
        {
          videoId: legado.contenido.videoId,
          titulo: null,
          descripcion: null,
        },
      ];
      setVideos(unico);
      setGuardado(unico);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  // Título automático desde YouTube (oEmbed). Nunca bloquea: si falla, se
  // escribe a mano.
  useEffect(() => {
    const analisis = analizarEnlaceYouTube(borrador.url);
    if (!analisis) {
      ultimoPedido.current = null;
      setBuscandoTitulo(false);
      setAvisoOembed(null);
      return;
    }
    if (ultimoPedido.current === analisis.videoId) return;
    ultimoPedido.current = analisis.videoId;

    let activo = true;
    const control = new AbortController();
    const temporizador = setTimeout(() => control.abort(), 3_500);
    setBuscandoTitulo(true);
    setAvisoOembed(null);

    fetch(`/api/youtube/oembed?videoId=${analisis.videoId}`, {
      signal: control.signal,
    })
      .then((respuesta) => respuesta.json())
      .then((datos: { ok?: boolean; titulo?: string | null }) => {
        if (!activo) return;
        if (datos?.ok && datos.titulo) {
          setBorrador((previo) =>
            previo.titulo.trim() ? previo : { ...previo, titulo: datos.titulo ?? "" },
          );
        } else {
          setAvisoOembed(
            "No pudimos traer el título desde YouTube. Escribilo a mano.",
          );
        }
      })
      .catch(() => {
        if (activo) {
          setAvisoOembed("YouTube no respondió a tiempo. Escribí el título a mano.");
        }
      })
      .finally(() => {
        if (!activo) return;
        setBuscandoTitulo(false);
        clearTimeout(temporizador);
      });

    return () => {
      activo = false;
      control.abort();
      clearTimeout(temporizador);
    };
    // Sólo depende de la URL: el resto son actualizaciones funcionales.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [borrador.url]);

  const agregar = () => {
    if (!analisisBorrador) {
      setError("El link no parece un video válido de YouTube.");
      return;
    }
    if (lleno) {
      setError(`Ya hay ${MAX_VIDEOS_LANDING} videos. Quitá uno para agregar otro.`);
      return;
    }
    if (duplicado) {
      setError("Ese video ya está en la lista.");
      return;
    }

    setVideos((previos) =>
      agregarVideo(previos, {
        videoId: analisisBorrador.videoId,
        titulo: borrador.titulo.trim() || null,
        descripcion: borrador.descripcion.trim() || null,
      }),
    );
    setBorrador({ url: "", titulo: "", descripcion: "" });
    ultimoPedido.current = null;
    setAvisoOembed(null);
    setError(null);
  };

  const guardar = async () => {
    setGuardando(true);
    setError(null);
    const resultado = await guardarVideosLanding(videos);
    setGuardando(false);

    if (!resultado.ok) {
      setSinSql(Boolean(resultado.sinSql));
      if (!resultado.sinSql) {
        setError(resultado.error ?? "No pudimos guardar los videos.");
      }
      toast({
        title: "No pudimos guardar los videos",
        description: resultado.error,
        tone: "error",
      });
      return;
    }

    setSinSql(false);
    setVideos(resultado.videos);
    setGuardado(resultado.videos);
    toast({
      title:
        resultado.videos.length === 0
          ? "Videos quitados de la landing"
          : "Videos actualizados",
      description: "La landing los toma en la próxima visita, sin caché vieja.",
      tone: "success",
    });
  };

  const quitarTodos = async () => {
    setGuardando(true);
    setError(null);
    const resultado = await guardarVideosLanding([]);
    setGuardando(false);

    if (!resultado.ok) {
      setSinSql(Boolean(resultado.sinSql));
      if (!resultado.sinSql) {
        setError(resultado.error ?? "No pudimos quitar los videos.");
      }
      return;
    }

    setSinSql(false);
    setVideos([]);
    setGuardado([]);
    toast({
      title: "Videos quitados de la landing",
      description: "El bloque de video deja de mostrarse.",
      tone: "success",
    });
  };

  const editarVideo = (
    indice: number,
    campo: "titulo" | "descripcion",
    valor: string,
  ) => {
    setVideos((previos) =>
      previos.map((video, posicion) =>
        posicion === indice
          ? { ...video, [campo]: valor.trim() ? valor : null }
          : video,
      ),
    );
  };

  const primero = videos[0] ?? null;

  return (
    <Card>
      <div className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Youtube aria-hidden="true" className="h-4 w-4 text-accent" />
              <h2 className="text-h2 text-ink">Videos de la landing</h2>
              <Badge tone={videos.length > 0 ? "accent" : "outline"}>
                {videos.length > 0
                  ? `${videos.length} de ${MAX_VIDEOS_LANDING}`
                  : "Sin videos"}
              </Badge>
            </div>
            <p className="mt-1 max-w-2xl text-sm text-ink-2">
              Hasta {MAX_VIDEOS_LANDING} links de YouTube para{" "}
              <code className="rounded bg-surface-2 px-1 text-xs">/inicio</code>.
              El título se completa solo al pegar el link y podés editarlo. El
              reproductor se carga únicamente cuando la persona toca “Ver video”.
            </p>
            <p className="mt-1 max-w-2xl text-xs text-ink-3">
              Estos videos son de la landing principal de GADU Control. No
              modifican la landing de cada comercio: eso se edita desde Mi
              Página.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void cargar()}
            loading={cargando}
            iconLeft={<RefreshCw className="h-4 w-4" />}
          >
            Recargar
          </Button>
        </div>

        {sinSql ? (
          <p className="flex items-start gap-2 rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2 text-sm text-ink-2">
            <AlertTriangle
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0 text-amber"
            />
            <span>
              Falta aplicar la Fase 80 (
              <code className="rounded bg-paper/60 px-1 text-xs">
                supabase/sql/fase80-videos-landing.sql
              </code>
              ). Mientras tanto podés validar y previsualizar los links, pero no
              se guardan.
            </span>
          </p>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-md border border-danger/40 bg-danger-soft/50 px-3 py-2 text-sm text-danger"
          >
            <AlertTriangle
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0"
            />
            {error}
          </p>
        ) : null}

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-start">
          <div className="space-y-4">
            {/* Alta de un video nuevo */}
            {lleno ? (
              <p className="rounded-md border border-line bg-surface-2/40 px-3 py-2 text-sm text-ink-2">
                Llegaste al máximo de {MAX_VIDEOS_LANDING} videos. Quitá uno para
                agregar otro.
              </p>
            ) : (
              <div className="space-y-3 rounded-lg border border-line p-3">
                <div className="flex w-full flex-col gap-1.5">
                  <label
                    htmlFor="landing-youtube"
                    className="text-sm font-medium text-ink-2"
                  >
                    Link de YouTube
                  </label>
                  <Input
                    id="landing-youtube"
                    type="url"
                    value={borrador.url}
                    onChange={(evento) =>
                      setBorrador((previo) => ({
                        ...previo,
                        url: evento.target.value,
                      }))
                    }
                    placeholder="https://www.youtube.com/watch?v=..."
                    autoComplete="off"
                    spellCheck={false}
                    disabled={ocupado}
                  />
                </div>

                <p className="text-xs text-ink-2">
                  Acepta <code className="text-xs">watch</code>,{" "}
                  <code className="text-xs">youtu.be</code>,{" "}
                  <code className="text-xs">shorts</code> y{" "}
                  <code className="text-xs">embed</code>.
                </p>

                {borrador.url.trim() && !analisisBorrador ? (
                  <p role="alert" className="text-sm text-danger">
                    No pudimos reconocer un video en ese link. Revisá que sea de
                    YouTube y que tenga un ID de 11 caracteres.
                  </p>
                ) : null}

                {analisisBorrador ? (
                  <p className="flex items-start gap-2 rounded-md border border-accent/25 bg-accent-soft/40 px-3 py-2 text-sm text-accent">
                    <CheckCircle2
                      aria-hidden="true"
                      className="mt-0.5 h-4 w-4 shrink-0"
                    />
                    <span>
                      Link válido · ID{" "}
                      <code className="text-xs">{analisisBorrador.videoId}</code>
                      {duplicado ? " · ya está en la lista" : ""}
                    </span>
                  </p>
                ) : null}

                <div className="flex w-full flex-col gap-1.5">
                  <label
                    htmlFor="landing-youtube-titulo"
                    className="flex items-center gap-2 text-sm font-medium text-ink-2"
                  >
                    Título
                    {buscandoTitulo ? (
                      <span className="inline-flex items-center gap-1 text-xs text-ink-3">
                        <LoaderCircle
                          aria-hidden="true"
                          className="h-3 w-3 animate-spin"
                        />
                        Buscando en YouTube…
                      </span>
                    ) : null}
                  </label>
                  <Input
                    id="landing-youtube-titulo"
                    value={borrador.titulo}
                    onChange={(evento) =>
                      setBorrador((previo) => ({
                        ...previo,
                        titulo: evento.target.value,
                      }))
                    }
                    placeholder="Se completa solo (podés cambiarlo)"
                    maxLength={TITULO_VIDEO_MAX}
                    disabled={ocupado}
                  />
                </div>

                {avisoOembed ? (
                  <p aria-live="polite" className="text-xs text-amber">
                    {avisoOembed}
                  </p>
                ) : null}

                <div className="flex w-full flex-col gap-1.5">
                  <label
                    htmlFor="landing-youtube-descripcion"
                    className="text-sm font-medium text-ink-2"
                  >
                    Descripción (opcional)
                  </label>
                  <Textarea
                    id="landing-youtube-descripcion"
                    value={borrador.descripcion}
                    onChange={(evento) =>
                      setBorrador((previo) => ({
                        ...previo,
                        descripcion: evento.target.value,
                      }))
                    }
                    placeholder="Se muestra debajo del reproductor en /inicio"
                    rows={2}
                    maxLength={DESCRIPCION_VIDEO_MAX}
                    disabled={ocupado}
                  />
                </div>

                <Button
                  variant="outline"
                  onClick={agregar}
                  disabled={ocupado || !analisisBorrador || duplicado}
                  iconLeft={<Plus className="h-4 w-4" />}
                >
                  Agregar a la lista
                </Button>
              </div>
            )}

            {/* Lista ordenada */}
            {videos.length > 0 ? (
              <ol className="space-y-3">
                {videos.map((video, indice) => (
                  <li
                    key={video.videoId}
                    className="space-y-2 rounded-lg border border-line p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <img
                          src={urlMiniaturaYouTube(video.videoId)}
                          alt=""
                          aria-hidden="true"
                          className="h-9 w-16 shrink-0 rounded object-cover"
                          loading="lazy"
                          decoding="async"
                        />
                        <p className="truncate text-sm font-semibold text-ink">
                          Video {indice + 1}
                          <code className="ml-1.5 text-xs font-normal text-ink-3">
                            {video.videoId}
                          </code>
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Subir video ${indice + 1}`}
                          disabled={ocupado || indice === 0}
                          onClick={() =>
                            setVideos((previos) => moverVideo(previos, indice, -1))
                          }
                        >
                          <ArrowUp aria-hidden="true" className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Bajar video ${indice + 1}`}
                          disabled={ocupado || indice === videos.length - 1}
                          onClick={() =>
                            setVideos((previos) => moverVideo(previos, indice, 1))
                          }
                        >
                          <ArrowDown aria-hidden="true" className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Quitar video ${indice + 1}`}
                          className="text-danger"
                          disabled={ocupado}
                          onClick={() =>
                            setVideos((previos) => quitarVideo(previos, indice))
                          }
                        >
                          <Trash2 aria-hidden="true" className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>

                    <Input
                      value={video.titulo ?? ""}
                      onChange={(evento) =>
                        editarVideo(indice, "titulo", evento.target.value)
                      }
                      placeholder="Título del video"
                      aria-label={`Título del video ${indice + 1}`}
                      maxLength={TITULO_VIDEO_MAX}
                      disabled={ocupado}
                    />
                    <Textarea
                      value={video.descripcion ?? ""}
                      onChange={(evento) =>
                        editarVideo(indice, "descripcion", evento.target.value)
                      }
                      placeholder="Descripción corta (opcional)"
                      aria-label={`Descripción del video ${indice + 1}`}
                      rows={2}
                      maxLength={DESCRIPCION_VIDEO_MAX}
                      disabled={ocupado}
                    />
                  </li>
                ))}
              </ol>
            ) : (
              <div className="flex aspect-video items-center justify-center rounded-xl border border-dashed border-line bg-surface-2/40 px-4 text-center text-sm text-ink-2">
                Todavía no hay videos cargados.
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => void guardar()}
                loading={guardando}
                disabled={ocupado || sinSql || !cambios}
                iconLeft={<Save className="h-4 w-4" />}
              >
                {videos.length === 0 ? "Guardar sin videos" : "Guardar en la landing"}
              </Button>
              <Button
                variant="ghost"
                onClick={() => void quitarTodos()}
                disabled={ocupado || sinSql || guardado.length === 0}
                iconLeft={<Trash2 className="h-4 w-4" />}
              >
                Quitar todos
              </Button>
            </div>

            <p className="text-xs text-ink-2">
              La landing no usa caché estática para este bloque: el cambio se ve
              en la próxima visita. Hasta que la persona toque “Ver video”, no se
              carga el reproductor ni se envían cookies de YouTube.
            </p>
          </div>

          <div>
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-ink-2">
              Vista previa {videos.length > 1 ? "· Video 1" : ""}
            </p>
            {primero ? (
              <VideoYouTube
                videoId={primero.videoId}
                titulo={primero.titulo ?? "Vista previa del video de la landing"}
              />
            ) : analisisBorrador ? (
              <VideoYouTube
                videoId={analisisBorrador.videoId}
                titulo="Vista previa del video de la landing"
              />
            ) : (
              <div className="flex aspect-video items-center justify-center rounded-xl border border-dashed border-line bg-surface-2/40 px-4 text-center text-sm text-ink-2">
                Pegá un link válido para ver la miniatura y probar el reproductor.
              </div>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}
