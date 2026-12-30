/**
 * UpdatePrompt — aviso discreto de "Nueva versión disponible".
 *
 * - No bloquea la interfaz (no es modal) y no roba el foco.
 * - Si hay trabajo pendiente, "Actualizar" pide confirmación explícita y
 *   explica qué se perdería. No promete conservar datos de formularios:
 *   la app no guarda borradores.
 * - Responsive: barra inferior en móvil (respeta safe-area), tarjeta en la
 *   esquina inferior izquierda en escritorio (lejos del carrito/acciones).
 */
import React, { useEffect, useState, useSyncExternalStore } from 'react'
import { FiRefreshCw, FiX, FiAlertTriangle } from 'react-icons/fi'
import { useVersionCheck } from './useVersionCheck.js'
import { getPendingWork, subscribePendingWork, installPendingWorkTracking } from './pendingWork.js'

const usePendingReasons = () => {
  // Se lee bajo demanda: getPendingWork crea un array nuevo, así que el
  // snapshot es un string estable.
  const key = useSyncExternalStore(subscribePendingWork, () => getPendingWork().join('|'))
  return key ? key.split('|') : []
}

export default function UpdatePrompt({ enabled }) {
  useEffect(() => { installPendingWorkTracking() }, [])
  const { showPrompt, stuck, update, snooze } = useVersionCheck(enabled === undefined ? undefined : { enabled })
  const reasons = usePendingReasons()
  const [confirming, setConfirming] = useState(false)

  useEffect(() => { if (!showPrompt) setConfirming(false) }, [showPrompt])
  if (!showPrompt) return null

  const busy = reasons.length > 0
  const onUpdate = () => { if (busy && !confirming) setConfirming(true); else update() }

  return (
    <div
      role="status"
      aria-live="polite"
      data-pending-ignore
      className="fixed z-[60] inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] sm:inset-x-auto sm:left-4 sm:bottom-4 sm:max-w-sm
        rounded-2xl border border-gray-200 dark:border-gray-700 bg-white/95 dark:bg-gray-800/95 backdrop-blur
        shadow-lg shadow-black/10 p-4 text-sm text-gray-700 dark:text-gray-200 animate-[toastIn_240ms_cubic-bezier(0.22,1,0.36,1)]"
    >
      <div className="flex items-start gap-3">
        <span className={`mt-0.5 shrink-0 grid place-items-center w-8 h-8 rounded-full ${confirming ? 'bg-amber-100 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400' : 'bg-primary/10 text-primary'}`}>
          {confirming ? <FiAlertTriangle size={16}/> : <FiRefreshCw size={16}/>}
        </span>
        <div className="min-w-0 flex-1">
          {!confirming ? (<>
            <p className="font-semibold text-gray-900 dark:text-white">Nueva versión disponible</p>
            <p className="mt-0.5 text-gray-500 dark:text-gray-400">
              {busy
                ? 'Podés actualizar cuando termines de trabajar. No vamos a recargar mientras tengas cambios.'
                : 'Actualizamos el sistema con mejoras. Tu sesión y tu carrito se mantienen.'}
              {stuck && ' Si el aviso persiste, cerrá y volvé a abrir la pestaña.'}
            </p>
          </>) : (<>
            <p className="font-semibold text-gray-900 dark:text-white">¿Actualizar igual?</p>
            <ul className="mt-1 list-disc pl-4 text-gray-500 dark:text-gray-400">
              {reasons.map((r) => <li key={r}>{r}</li>)}
            </ul>
            <p className="mt-1 text-gray-500 dark:text-gray-400">Si actualizás ahora, eso se pierde. Tu sesión se mantiene.</p>
          </>)}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={onUpdate}
              className={`min-h-[40px] px-4 rounded-full font-semibold text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-primary dark:focus-visible:ring-offset-gray-800
                ${confirming ? 'bg-amber-600 hover:bg-amber-700' : 'bg-primary hover:bg-red-600'}`}>
              {confirming ? 'Actualizar igual' : 'Actualizar'}
            </button>
            <button type="button" onClick={() => (confirming ? setConfirming(false) : snooze())}
              className="min-h-[40px] px-4 rounded-full font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
              {confirming ? 'Seguir trabajando' : 'Más tarde'}
            </button>
          </div>
        </div>
        {!confirming && (
          <button type="button" onClick={snooze} aria-label="Cerrar aviso"
            className="shrink-0 -mr-1 -mt-1 p-2 rounded-full text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
            <FiX size={16}/>
          </button>
        )}
      </div>
    </div>
  )
}
