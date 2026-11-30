import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { IconButton } from "@/components/brand/IconButton";
import { formatGbp, STATUS_COPY, STATUS_VARIANT } from "@/components/brand/ProductLabel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EnquiryForm } from "@/features/enquiry/components/EnquiryForm";
import { buildMailtoLink } from "@/features/enquiry/lib/mailto";
import { attachHls } from "@/features/film/lib/hls";
import { exitFullscreenIfActive } from "@/features/film/lib/fullscreen";
import { env } from "@/lib/env";
import { siteMediaUrl } from "@/lib/storage";
import { cn } from "@/lib/utils";

import type { ProductDetail } from "./lib/queries";

export interface ProductOverlayProps {
  /** The requested slug (from the route) — null means "nothing open". */
  slug: string | null;
  /** undefined while the query for `slug` is still loading; null once it
   * resolves to "no such published product" (e.g. a stale/bad link). */
  product: ProductDetail | null | undefined;
  onClose: () => void;
}

function prefersReducedData(): boolean {
  if (typeof navigator === "undefined") return false;
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return connection?.saveData === true;
}

/**
 * The product overlay (FR-4.3–FR-4.5, Phase 3 T3) — opened from a Shop node
 * or a direct /shop/:slug deep link (App.tsx redirects that into this same
 * /gallery/* splat so the persistent Board never remounts; see
 * galleryRoute.ts's productSlugFromSplat comment). Open state is entirely
 * derived from the route, same pattern as PhotoViewer.tsx: Gallery.tsx
 * passes `slug`/`product` down rather than this component keeping its own
 * open state, so browser Back closing it is free.
 *
 * Built directly on @radix-ui/react-dialog, not shadcn's preset Dialog
 * (whose classes assume a small centred box and nothing else) — the same
 * reasoning PhotoViewer.tsx already gives for why. One DOM tree styled two
 * ways via responsive Tailwind classes: a bottom sheet (full width, rounded
 * top corners, slides up) below the `sm` breakpoint, a centred card above
 * it — not two components, since nothing here needs genuinely different
 * interaction logic between the two, only layout.
 */
export function ProductOverlay({ slug, product, onClose }: ProductOverlayProps) {
  const [view, setView] = useState<"pictures" | "video">("pictures");
  const [pictureIndex, setPictureIndex] = useState(0);
  const [showForm, setShowForm] = useState(false);
  // Muted by default, matching the autoplay policy every browser requires
  // for that anyway — docs/decisions.md D-71, client feedback: the
  // turntable videos already carry their own real ambient audio (preserved
  // through D-70's ffmpeg transcode), so a simple per-card toggle is enough
  // rather than sourcing anything new.
  const [isMuted, setIsMuted] = useState(true);
  const videoRef = useRef<HTMLVideoElement>(null);

  // Reset to the gallery's first picture whenever a different product opens.
  useEffect(() => {
    setView("pictures");
    setPictureIndex(0);
    setShowForm(false);
    setIsMuted(true);
  }, [slug]);

  // Imperative, not just the `muted` JSX prop: browsers only read that prop
  // to set the video element's *initial* muted state and don't reliably
  // react to it changing afterwards, so a later toggle needs to set the
  // real DOM property directly — the same reasoning this file's own
  // play()/pause() calls already follow for everything else video-related.
  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = isMuted;
  }, [isMuted, view]);

  // Defensive, not just a FilmStage-side fix: a Dialog portaled to body
  // (any z-index) can't be interacted with while the browser is in actual
  // Fullscreen-API mode on a *different* element — fullscreen content sits
  // in the browser's own top layer, above everything else regardless of
  // CSS stacking, so every click here would silently fail to hit-test at
  // all until it's exited. FilmStage no longer requests fullscreen for an
  // already-unlocked visit, but this guards the remaining real case too
  // (a genuine first watch, Continue clicked, fullscreen mid-exit) rather
  // than trusting that exit's own timing always wins the race.
  useEffect(() => {
    if (slug) void exitFullscreenIfActive();
  }, [slug]);

  // Found in review (Phase 4 T4): T4's own upload pipeline uploads product
  // videos as a direct MP4/WebM file, never HLS (AGENTS.md's "no automatic
  // transcoding in the admin" rule, and docs/decisions.md D-06, both rule
  // out building a client-side HLS encoder here) — but this effect
  // previously only ever tried `hlsMaster`, so an uploaded video's media
  // row would validate and even show the Pictures/Video toggle, yet never
  // actually play. `storagePath` (a video's own direct file) was already
  // read into `ProductMedia` for exactly this case; it just wasn't used.
  const hasVideo = !!product?.video && (!!product.video.hlsMaster || !!product.video.storagePath) && !prefersReducedData();

  // FR-4.4: starts when visible (the Video tab is the one showing), pauses
  // when hidden (any other tab, or the dialog closes) — not a viewport
  // IntersectionObserver, since the whole dialog is either fully open or
  // unmounted, never partially scrolled off-screen.
  useEffect(() => {
    const video = videoRef.current;
    const masterUrl = product?.video?.hlsMaster;
    const directUrl = product?.video?.storagePath;
    if (!video || view !== "video") return;

    // Optional chaining, not a bare .catch(): real browsers always return a
    // Promise from play(), but jsdom's play() returns undefined (found via
    // this file's own test, the first to actually switch to the video view
    // and let this effect run) — a bare .catch() would throw there instead
    // of just doing nothing, which is the correct behaviour either way.
    const tryPlay = () =>
      void video.play()?.catch(() => {
        // Autoplay can be blocked even when muted on some browsers; the
        // poster frame (still shown via the <video poster> attribute until
        // playback starts) is an acceptable static fallback rather than
        // forcing a tap-to-play control onto a purely decorative loop.
      });

    if (masterUrl) {
      const controller = attachHls(video, siteMediaUrl(masterUrl), {
        // A turntable loop failing to play is never worth blocking the
        // overlay over — fall back to the picture gallery, same spirit as
        // FilmStage's own fallback chain but with nothing left to retry
        // automatically (there's no "Watch once" gate riding on this video).
        onFatalError: () => setView("pictures"),
      });
      tryPlay();
      return () => controller.destroy();
    }

    if (directUrl) {
      video.src = siteMediaUrl(directUrl);
      tryPlay();
      // Found in review (CodeRabbit, PR #11): removeAttribute() alone
      // doesn't invoke the media element's resource selection algorithm,
      // so it doesn't abort an in-flight download — pause() + load()
      // (the same reset the native-HLS path already gets via hls.js's own
      // destroy()) actually releases the resource.
      return () => {
        video.pause();
        video.removeAttribute("src");
        video.load();
      };
    }
  }, [product?.video?.hlsMaster, product?.video?.storagePath, view]);

  useEffect(() => {
    const video = videoRef.current;
    if (video && view !== "video") video.pause();
  }, [view]);

  if (!slug) return null;

  const pictures = product?.pictures ?? [];
  const activePicture = pictures[pictureIndex] ?? product?.poster ?? null;
  const posterUrl = product?.poster?.renditions["1280"]
    ? siteMediaUrl(product.poster.renditions["1280"])
    : undefined;

  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[70] bg-black/80" />
        <DialogPrimitive.Content
          className={cn(
            "fixed inset-x-0 bottom-0 z-[71] flex max-h-[92dvh] flex-col overflow-hidden rounded-t-2xl bg-surface-light text-surface-light-foreground outline-none",
            // Wider, and the media area below is now a capped-height banner
            // rather than a full-width square (client feedback: "you don't
            // need a scroll for a product listing") — at 640px wide, a
            // literal 1:1 square image was ~640px tall on its own, leaving
            // too little of even a tall dialog for the name/price/bullets/
            // buttons below it to fit without scrolling.
            "sm:inset-auto sm:left-1/2 sm:top-1/2 sm:bottom-auto sm:w-[720px] sm:max-h-[90dvh] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
          )}
        >
          {/* Drag-handle affordance — decorative only (nothing here is
           * actually draggable yet, Escape/X/backdrop-click already close
           * it), mobile-only to read as "this is a sheet" per the mockup. */}
          <div className="flex justify-center pb-1 pt-2 sm:hidden" aria-hidden="true">
            <div className="h-1 w-10 rounded-full bg-surface-light-foreground/20" />
          </div>

          {/* z-10: without an explicit stacking order, this absolutely
           * positioned wrapper and the picture area below it
           * (`position: relative`, for its own pagination-dot/toggle
           * overlays) are both "positioned, z-index: auto" — CSS stacks
           * those in DOM order, so the picture area (declared later)
           * painted over this button and silently ate every click/tap on
           * it, close-overlay keyboard/Escape still worked, X/tap did not
           * (found by reproducing a real CI e2e failure locally: Close
           * never actually received the click, elementFromPoint at its
           * center resolved to the picture div instead). */}
          <div className="absolute right-3 top-3 z-10">
            <DialogPrimitive.Close asChild>
              <IconButton aria-label="Close">×</IconButton>
            </DialogPrimitive.Close>
          </div>

          {/* flex-1 min-h-0 is load-bearing, not decorative: without an
           * explicit min-height, a flex child's default min-height:auto
           * stops it shrinking below its own content's natural size, so
           * this div would grow to fit everything instead of clipping at
           * the parent's max-h-[90dvh]/max-h-[85dvh] and scrolling
           * internally — the dialog (and, because that overflow was
           * making the whole document scrollable, the Board's own
           * ResizeObserver-driven viewport measurement) visibly "wobbled"
           * as a result (found in review). */}
          <div className="min-h-0 flex-1 overflow-y-auto">
            {product === undefined && (
              <div className="p-8 text-center">
                {/* Radix requires Title/Description whenever Content is open
                 * — sr-only here since "Loading…" has nothing worth a
                 * sighted heading, unlike the two states below. */}
                <DialogPrimitive.Title className="sr-only">Loading product</DialogPrimitive.Title>
                <DialogPrimitive.Description className="sr-only">
                  The product details are still loading.
                </DialogPrimitive.Description>
                <p className="text-sm text-surface-light-foreground/60" aria-hidden="true">
                  Loading…
                </p>
              </div>
            )}

            {product === null && (
              <div className="p-8 text-center">
                <DialogPrimitive.Title className="font-heading text-lg font-bold">
                  This item isn&apos;t available
                </DialogPrimitive.Title>
                <DialogPrimitive.Description className="mt-1 text-sm text-surface-light-foreground/70">
                  It may have sold out or been taken off display.
                </DialogPrimitive.Description>
              </div>
            )}

            {product && (
              <>
                <div className="relative h-[260px] w-full bg-black/10 sm:h-[320px]">
                  {view === "video" && hasVideo ? (
                    <video
                      ref={videoRef}
                      muted={isMuted}
                      loop
                      playsInline
                      poster={posterUrl}
                      className="h-full w-full object-cover"
                    />
                  ) : activePicture ? (
                    // The owner's own walkthrough (docs/decisions.md D-62):
                    // "what we show is the still image and then when they
                    // click on it the video now starts playing" — a real
                    // <button>, not just an onClick div, so it's reachable
                    // the same way the Pictures/Video pills already are.
                    // Kept additive alongside those pills (not replacing
                    // them) since tapping the image isn't otherwise
                    // discoverable — the "▶" hint makes it so.
                    hasVideo ? (
                      <button
                        type="button"
                        onClick={() => setView("video")}
                        aria-label="Play the turntable video"
                        className="group relative block h-full w-full"
                      >
                        <img
                          src={siteMediaUrl(activePicture.renditions["1280"] ?? activePicture.storagePath)}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                        <span
                          aria-hidden="true"
                          className="absolute inset-0 flex items-center justify-center bg-black/0 transition-colors group-hover:bg-black/20"
                        >
                          <span className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-white bg-black/40 text-xl text-white opacity-80 transition-opacity group-hover:opacity-100">
                            ▶
                          </span>
                        </span>
                      </button>
                    ) : (
                      <img
                        src={siteMediaUrl(activePicture.renditions["1280"] ?? activePicture.storagePath)}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    )
                  ) : null}

                  {pictures.length > 1 && view === "pictures" && (
                    <div className="absolute inset-x-0 bottom-2 flex items-center justify-center gap-1.5" aria-hidden="true">
                      {pictures.map((picture, index) => (
                        <button
                          key={picture.id}
                          type="button"
                          tabIndex={-1}
                          onClick={() => setPictureIndex(index)}
                          className={cn(
                            "h-1.5 w-1.5 rounded-full transition-colors",
                            index === pictureIndex ? "bg-primary" : "bg-black/30"
                          )}
                        />
                      ))}
                    </div>
                  )}

                  {hasVideo && (
                    <div className="absolute left-2 top-2 flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant={view === "pictures" ? "pill" : "pill-outline"}
                        size="sm"
                        onClick={() => setView("pictures")}
                      >
                        Pictures
                      </Button>
                      <Button
                        type="button"
                        variant={view === "video" ? "pill" : "pill-outline"}
                        size="sm"
                        onClick={() => setView("video")}
                      >
                        Video
                      </Button>
                    </div>
                  )}

                  {hasVideo && view === "video" && (
                    <div className="absolute bottom-2 right-2">
                      <IconButton
                        aria-label={isMuted ? "Unmute" : "Mute"}
                        onClick={() => setIsMuted((muted) => !muted)}
                      >
                        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor">
                          <path d="M4 9v6h4l5 5V4L8 9H4z" strokeWidth="1.5" strokeLinejoin="round" />
                          {isMuted ? (
                            <path d="M16 9l5 6M21 9l-5 6" strokeWidth="1.5" strokeLinecap="round" />
                          ) : (
                            <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8 8 0 0 1 0 12" strokeWidth="1.5" strokeLinecap="round" />
                          )}
                        </svg>
                      </IconButton>
                    </div>
                  )}
                </div>

                <div className="p-5 pb-[calc(20px+env(safe-area-inset-bottom))]">
                  <div className="flex items-baseline justify-between gap-3">
                    <DialogPrimitive.Title className="font-heading text-xl font-bold">
                      {product.name}
                    </DialogPrimitive.Title>
                    <span className="font-heading text-xl font-bold">
                      {formatGbp(product.priceAmount, product.priceCurrency)}
                    </span>
                  </div>

                  <div className="mt-2 flex items-center gap-1.5">
                    <Badge variant={STATUS_VARIANT[product.status]}>{STATUS_COPY[product.status]}</Badge>
                    {product.onSale && <Badge variant="outline">Sale</Badge>}
                  </div>

                  {product.bullets.length > 0 && (
                    <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
                      {product.bullets.map((bullet, index) => (
                        <li key={index}>{bullet}</li>
                      ))}
                    </ul>
                  )}

                  <DialogPrimitive.Description className="mt-3 text-sm text-surface-light-foreground/70">
                    {product.description ?? product.name}
                  </DialogPrimitive.Description>

                  {/* T4 (FR-5.1) mailto purchase. The in-stock case is
                   * mailto-only now (docs/decisions.md D-71, client
                   * feedback: removed the "Use the form instead" fallback
                   * button) — EnquiryForm stays wired here only for the
                   * sold-item case just below, where there's no mailto
                   * equivalent (nothing to buy, so no "Buy" link to offer;
                   * "Ask about something similar" has to open a real form
                   * instead). C3 (phases/PHASE-3-shop-and-enquiry.md). */}
                  {showForm ? (
                    <div className="mt-5">
                      <button
                        type="button"
                        onClick={() => setShowForm(false)}
                        className="mb-3 text-sm text-surface-light-foreground/70 underline underline-offset-2"
                      >
                        ← Back
                      </button>
                      <EnquiryForm productId={product.id} productName={product.name} />
                    </div>
                  ) : (
                    <div className="mt-5 flex flex-wrap items-center gap-2">
                      {product.status === "sold" ? (
                        <Button type="button" variant="pill" onClick={() => setShowForm(true)}>
                          Ask about something similar
                        </Button>
                      ) : (
                        <>
                          <Button asChild variant="pill">
                            <a
                              href={buildMailtoLink({
                                to: env.VITE_OWNER_EMAIL,
                                productName: product.name,
                                priceAmount: product.priceAmount,
                                priceCurrency: product.priceCurrency,
                                pageUrl: `${window.location.origin}/shop/${product.slug}`,
                                bullets: product.bullets,
                              })}
                            >
                              Buy / Enquire
                            </a>
                          </Button>
                        </>
                      )}
                      <Button
                        type="button"
                        variant="pill-outline"
                        // pill-outline's own border-white/40 text-foreground
                        // assumes the site's dark theme — invisible on this
                        // section's cream bg-surface-light (found by the
                        // client: "why are text too white when the
                        // background is white also"). Overridden, not a new
                        // variant: every other pill-outline use in this file
                        // sits on the dark image area above, where the
                        // default is correct.
                        className="border-surface-light-foreground/30 text-surface-light-foreground hover:bg-surface-light-foreground/10"
                        onClick={() => {
                          navigator.clipboard
                            .writeText(env.VITE_OWNER_EMAIL)
                            .then(() => toast("Email address copied"))
                            .catch(() => toast("Couldn't copy — the address is " + env.VITE_OWNER_EMAIL));
                        }}
                      >
                        Copy email address
                      </Button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
