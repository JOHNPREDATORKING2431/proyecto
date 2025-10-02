// src/app/[ruta]/MovementsPage.tsx
'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { FaCarSide, FaSignInAlt, FaSignOutAlt, FaVideo, FaTimes, FaExchangeAlt } from 'react-icons/fa';
import { useLanguage } from '@/contexts/LanguageContext';

// --- Reutilización de Tipos y Helpers de la Parte 1 (VehiclesPage) ---

// Tipos requeridos para el reconocimiento de placas
interface PlateResult {
    plate?: string;
    score?: number;
    confidence?: number;
}

interface PlateRecognizerResponse {
    results?: PlateResult[];
}

// Funciones auxiliares para manejo de API y errores (Parte 1)
async function readBodyAsMaybeJson(res: Response): Promise<unknown | null> {
    const text = await res.text();
    if (!text) return null;
    try {
        return JSON.parse(text);
    } catch {
        return text;
    }
}

function extractMessage(body: unknown, fallback: string) {
    if (typeof body === 'string') return body;
    if (body && typeof body === 'object') {
        const b = body as Record<string, unknown>;
        if (typeof b.message === 'string') return b.message;
        if (typeof b.detail === 'string') return b.detail;
    }
    return fallback;
}

function getErrorMessage(err: unknown) {
    if (err instanceof Error) return err.message;
    if (typeof err === 'string') return err;
    try {
        return JSON.stringify(err);
    } catch {
        return String(err);
    }
}

// Validación de Placa (Unificada de Parte 1 y 2, usando la regex más estricta de Parte 1)
const validatePlate = (plate: string) => {
    const cleaned = (plate || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    return /^[A-Z0-9-]{3,8}$/.test(cleaned) ? cleaned : null;
};

// --- Tipos y Helpers de la Parte 2 (MovementsPage) ---

type Movimiento = {
    id: string;
    tipo: 'Entrada' | 'Salida';
    placa: string;
    hora: string;
    createdAt: string;
};

// =========================================================================

export default function MovementsPage() {
    const { t } = useLanguage();
    const [movimientos, setMovimientos] = useState<Movimiento[]>([]);
    const [placa, setPlaca] = useState('');
    const [horaActual, setHoraActual] = useState(new Date());
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [isMobile, setIsMobile] = useState<boolean>(false);
    const pollingRef = useRef<number | null>(null);

    // --- Estados y Refs para Cámara/Reconocimiento (Parte 1) ---
    const [mode, setMode] = useState<'manual' | 'auto'>('manual');
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const [recognizing, setRecognizing] = useState(false);
    const [lastConfidence, setLastConfidence] = useState<number | null>(null);
    // --- Fin Estados/Refs Cámara ---

    const API_URL = process.env.NEXT_PUBLIC_MOVEMENTS_API ?? 'https://6870b1767ca4d06b34b7971d.mockapi.io/movimientos';
    const PLATE_API_KEY = process.env.NEXT_PUBLIC_PLATE_API_KEY ?? '';

    // Detectar móvil / tablet
    useEffect(() => {
        const mm = () => setIsMobile(window.matchMedia('(max-width: 768px)').matches);
        mm();
        window.addEventListener('resize', mm);
        return () => window.removeEventListener('resize', mm);
    }, []);

    // Hora actual (reloj)
    useEffect(() => {
        const timer = setInterval(() => setHoraActual(new Date()), 1000);
        return () => clearInterval(timer);
    }, []);

    // Fetch con manejo de errores (Actualizada para usar helpers de Parte 1)
    const fetchMovimientos = useCallback(async () => {
        try {
            setError(null);
            setLoading(true);
            const res = await fetch(API_URL, { cache: 'no-store' });
            const parsed = await readBodyAsMaybeJson(res);

            if (!res.ok) {
                const message = extractMessage(parsed, `Status ${res.status}`);
                throw new Error(message);
            }
            const data: Movimiento[] = Array.isArray(parsed) ? parsed : [];
            const ordenados = data.sort(
                (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
            );
            setMovimientos(ordenados);
        } catch (err: unknown) {
            const msg = getErrorMessage(err);
            setError(t('movements.fetchError') ? `${t('movements.fetchError')}: ${msg}` : `Error al obtener movimientos: ${msg}`);
        } finally {
            setLoading(false);
        }
    }, [t, API_URL]);

    // Fetch y polling
    useEffect(() => {
        fetchMovimientos();

        pollingRef.current = window.setInterval(() => {
            fetchMovimientos().catch(() => {/* Handled in fetchMovimientos */});
        }, 3000);

        return () => {
            if (pollingRef.current) window.clearInterval(pollingRef.current);
        };
    }, [fetchMovimientos]); // Añadir fetchMovimientos a dependencias del hook (necesario por useCallback)

    // Función de registro manual
    const registrar = useCallback(async (tipo: 'Entrada' | 'Salida', plateOverride?: string) => {
        const placaAUsar = plateOverride || placa;
        const placaVal = validatePlate(placaAUsar);
        
        if (!placaVal) {
            setError(t('movements.invalidPlate') ?? 'Placa inválida');
            return;
        }

        const nuevo = {
            tipo,
            placa: placaVal,
            hora: horaActual.toLocaleTimeString(),
            createdAt: new Date().toISOString(),
        };

        try {
            setLoading(true);
            setError(null);
            const res = await fetch(API_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(nuevo),
            });

            const parsed = await readBodyAsMaybeJson(res);

            if (!res.ok) {
                const message = extractMessage(parsed, `Status ${res.status}`);
                throw new Error(message);
            }

            setPlaca('');
            await fetchMovimientos();
            setError(t('movements.registeredSuccess') ?? `${tipo} de vehículo ${placaVal} registrada.`); // Mensaje de éxito
        } catch (err: unknown) {
            const msg = getErrorMessage(err);
            setError(t('movements.postError') ? `${t('movements.postError')}: ${msg}` : `Error al registrar: ${msg}`);
        } finally {
            setLoading(false);
        }
    }, [placa, horaActual, API_URL, fetchMovimientos, t]);

    // --- Lógica de la Cámara (Reutilizada de Parte 1) ---

    const getCanvas = useCallback(() => {
        if (!canvasRef.current) canvasRef.current = document.createElement('canvas');
        return canvasRef.current;
    }, []);

    const stopCamera = useCallback(() => {
        if (streamRef.current) {
            streamRef.current.getTracks().forEach((t) => t.stop());
            streamRef.current = null;
        }
        if (videoRef.current) {
            try {
                videoRef.current.pause();
                (videoRef.current as HTMLVideoElement).srcObject = null;
            } catch { /* ignore */ }
        }
    }, []);

    const startCamera = useCallback(async () => {
        if (streamRef.current) return;
        try {
            if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
                setError(t('vehicles.browserNotSupported') ?? 'Tu navegador no soporta cámara');
                return;
            }
            const constraints: MediaStreamConstraints = {
                video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
                audio: false,
            };
            const stream = await navigator.mediaDevices.getUserMedia(constraints);
            streamRef.current = stream;
            if (videoRef.current) {
                videoRef.current.srcObject = stream;
                try {
                    await videoRef.current.play();
                } catch { /* autoplay blocked */ }
            }
            setError(t('vehicles.cameraStarted') ?? 'Cámara iniciada. Enfoca la placa.');
        } catch (err: unknown) {
            console.error('Error iniciando cámara', err);
            setError(t('vehicles.cameraError') ?? `Error al iniciar la cámara: ${getErrorMessage(err)}`);
            stopCamera();
        }
    }, [t, stopCamera]);

    // Efecto para controlar la cámara según el modo
    useEffect(() => {
        if (mode === 'auto') startCamera();
        else stopCamera();

        return () => {
            if (streamRef.current) stopCamera();
        };
    }, [mode, startCamera, stopCamera]);

    // Función de captura y reconocimiento (Adaptada para registrar movimiento)
    const captureAndRecognize = async (tipo: 'Entrada' | 'Salida') => {
        const video = videoRef.current;
        if (!video || video.paused || video.ended || video.srcObject === null) {
            return setError(t('vehicles.cameraNotStarted') ?? 'Cámara no iniciada. Cambia a modo manual o reinicia la cámara.');
        }
        if (!PLATE_API_KEY) return setError(t('vehicles.missingApiKey') ?? 'Falta API key para el reconocimiento de placas.');

        try {
            setRecognizing(true);
            setLastConfidence(null);
            setError(t('vehicles.sendingRecognition') ?? 'Enviando a reconocimiento...');

            const canvas = getCanvas();
            canvas.width = video.videoWidth || 1280;
            canvas.height = video.videoHeight || 720;
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('No se pudo crear contexto del canvas');
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

            const blob: Blob | null = await new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.7));
            if (!blob) throw new Error(t('vehicles.captureError') ?? 'Error al capturar imagen');

            const formData = new FormData();
            formData.append('upload', blob, 'plate.jpg');
            formData.append('regions', 'co'); // Ajusta la región según tu necesidad

            const res = await fetch('https://api.platerecognizer.com/v1/plate-reader/', {
                method: 'POST',
                headers: {
                    Authorization: `Token ${PLATE_API_KEY}`,
                },
                body: formData,
            });

            if (!res.ok) {
                const errJson = await readBodyAsMaybeJson(res);
                const errMessage = extractMessage(errJson, res.statusText || `HTTP ${res.status}`);
                throw new Error(`API error ${res.status}: ${errMessage}`);
            }

            const data = (await res.json()) as PlateRecognizerResponse;

            if (data.results && data.results.length > 0) {
                const r = data.results[0];
                const plateDetected = (r.plate || '').toString().toUpperCase().replace(/[^A-Z0-9-]/g, '');
                const confidence = (r.score ?? r.confidence) ?? null;
                setLastConfidence(confidence ?? null);

                if (validatePlate(plateDetected)) {
                    // Si se detecta una placa válida, se registra el movimiento
                    setError(t('vehicles.plateDetected') ?? `Placa detectada: ${plateDetected}. Registrando ${tipo}...`);
                    await registrar(tipo, plateDetected); // Llama a la función de registro con la placa detectada

                } else {
                    setError(t('vehicles.plateInvalid') ?? 'Placa detectada pero no válida. Confianza: ' + (confidence * 100).toFixed(1) + '%');
                }
            } else {
                setError(t('vehicles.noPlateDetected') ?? 'No se detectó ninguna placa en la imagen.');
            }
        } catch (err: unknown) {
            console.error('Error reconocimiento:', err);
            setError((t('vehicles.recognitionError') ?? 'Error de reconocimiento') + ': ' + getErrorMessage(err));
        } finally {
            setRecognizing(false);
        }
    };
    // --- Fin Lógica de la Cámara ---


    return (
        <div className="space-y-6 max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
            {/* Encabezado */}
            <div className="bg-gradient-to-r from-slate-700 to-slate-900 dark:from-slate-900 dark:to-black text-white p-6 rounded-2xl shadow-xl">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div className="flex items-center gap-4">
                        <div className="p-3 rounded-lg bg-white/10">
                            <FaCarSide className="text-3xl" />
                        </div>
                        <div>
                            <h2 className="text-2xl sm:text-3xl font-semibold">{t('movements.title') ?? 'Control de Movimientos'}</h2>
                            <p className="text-sm text-slate-200/90 mt-1">{t('movements.subtitle') ?? 'Registra entradas y salidas en tiempo real'}</p>
                        </div>
                    </div>

                    <div className="text-sm text-slate-200 text-right">
                        <div>{horaActual.toLocaleDateString()}</div>
                        <div className="font-medium text-xl">{horaActual.toLocaleTimeString()}</div>
                    </div>
                </div>
            </div>
            
            {/* Formulario/Cámara de Registro */}
            <div className="bg-white dark:bg-gray-800 p-5 sm:p-6 rounded-2xl shadow-md border border-gray-200 dark:border-gray-700">
                <div className="flex justify-between items-center mb-4 flex-wrap gap-2">
                    <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-100">{t('movements.registerNew') ?? 'Registrar movimiento'}</h3>
                    
                    <div className="flex gap-2">
                        <button
                            type="button"
                            onClick={() => { setMode('manual'); setLastConfidence(null); setError(null); }}
                            className={`px-3 py-1 text-sm rounded-md transition ${mode === 'manual' ? 'bg-blue-600 text-white shadow-md' : 'bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-white'}`}
                        >
                            <FaExchangeAlt className="inline mr-1 text-xs" /> {t('vehicles.manualMode') ?? 'Manual'}
                        </button>
                        <button
                            type="button"
                            onClick={() => { setMode('auto'); setLastConfidence(null); setError(null); }}
                            className={`px-3 py-1 text-sm rounded-md transition ${mode === 'auto' ? 'bg-blue-600 text-white shadow-md' : 'bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-white'}`}
                            disabled={!PLATE_API_KEY}
                            title={!PLATE_API_KEY ? 'Requiere NEXT_PUBLIC_PLATE_API_KEY' : undefined}
                        >
                            <FaVideo className="inline mr-1 text-xs" /> {t('vehicles.autoMode') ?? 'Automático'}
                        </button>
                        {!PLATE_API_KEY && <div className="text-red-500 text-sm flex items-center">🚨 Falta API Key</div>}
                    </div>
                </div>

                {/* Mensajes de estado (Error/Éxito) */}
                {error && (
                    <div className={`mb-4 p-3 rounded-lg flex items-center justify-between ${error.includes('Error') || error.includes('Inválida') ? 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200' : 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200'}`}>
                        <span className='break-words'>{error}</span>
                        <button onClick={() => setError(null)} className="ml-4 text-lg text-red-800 dark:text-red-200"><FaTimes /></button>
                    </div>
                )}
                {loading && <div className="mb-3 text-sm text-blue-600 dark:text-blue-400">Cargando/Registrando...</div>}

                {/* Modo Manual */}
                {mode === 'manual' && (
                    <form
                        onSubmit={(e) => { e.preventDefault(); registrar('Entrada'); }}
                        className="flex flex-col sm:flex-row gap-3 items-stretch"
                        aria-describedby="movements-form-desc"
                    >
                        <label className="sr-only" htmlFor="plate-input">{t('movements.platePlaceholder') ?? 'Placa'}</label>
                        <input
                            id="plate-input"
                            type="text"
                            placeholder={t('movements.platePlaceholder') ?? 'Placa (ej: ABC123)'}
                            value={placa}
                            onChange={(e) => setPlaca(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))}
                            className="flex-1 p-3 border border-gray-300 dark:border-gray-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-600 dark:bg-gray-900 dark:text-white shadow-sm font-bold tracking-widest"
                            aria-label={t('movements.platePlaceholder') ?? 'Placa'}
                            maxLength={8}
                        />

                        <div className="flex gap-2">
                            <button
                                type="button"
                                onClick={() => registrar('Entrada')}
                                disabled={loading || !validatePlate(placa)}
                                className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-sm disabled:opacity-60 transition"
                                aria-label={t('movements.entry') ?? 'Registrar entrada'}
                            >
                                <FaSignInAlt /> {t('movements.entry') ?? 'Entrada'}
                            </button>

                            <button
                                type="button"
                                onClick={() => registrar('Salida')}
                                disabled={loading || !validatePlate(placa)}
                                className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold shadow-sm disabled:opacity-60 transition"
                                aria-label={t('movements.exit') ?? 'Registrar salida'}
                            >
                                <FaSignOutAlt /> {t('movements.exit') ?? 'Salida'}
                            </button>
                        </div>
                    </form>
                )}

                {/* Modo Automático (Cámara) */}
                {mode === 'auto' && (
                    <div className="mt-4">
                        <div className="bg-gray-100 dark:bg-gray-700 p-3 rounded-xl border border-gray-300 dark:border-gray-600">
                            <div className="relative">
                                <video ref={videoRef} id="video" className="w-full h-48 sm:h-64 object-cover rounded-lg" autoPlay muted playsInline />
                                {/* Marco de enfoque */}
                                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                                    <div className="w-11/12 sm:w-3/4 lg:w-1/2 h-16 sm:h-20 border-4 border-yellow-400/80 rounded-lg shadow-[0_0_20px_rgba(255,255,0,0.5)]"></div>
                                </div>
                            </div>

                            <div className="mt-4 flex flex-col sm:flex-row gap-3 items-center">
                                <button
                                    type="button"
                                    onClick={() => captureAndRecognize('Entrada')}
                                    disabled={recognizing || loading || !PLATE_API_KEY}
                                    className="flex items-center justify-center gap-2 w-full sm:flex-1 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-sm disabled:opacity-60 transition"
                                >
                                    {recognizing ? t('vehicles.processing') ?? 'Procesando...' : <><FaSignInAlt /> {t('movements.captureEntry') ?? 'Capturar Entrada'}</>}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => captureAndRecognize('Salida')}
                                    disabled={recognizing || loading || !PLATE_API_KEY}
                                    className="flex items-center justify-center gap-2 w-full sm:flex-1 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold shadow-sm disabled:opacity-60 transition"
                                >
                                    {recognizing ? t('vehicles.processing') ?? 'Procesando...' : <><FaSignOutAlt /> {t('movements.captureExit') ?? 'Capturar Salida'}</>}
                                </button>
                                {lastConfidence !== null && <div className="text-sm text-gray-600 dark:text-gray-300 mt-2 sm:mt-0 sm:ml-auto">{t('vehicles.confidence') ?? 'Confianza'}: {(lastConfidence * 100).toFixed(1)}%</div>}
                            </div>
                        </div>
                    </div>
                )}
                
                {mode === 'manual' && (
                    <p id="movements-form-desc" className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                        {t('movements.formHelp') ?? 'Ingresa la placa y presiona Entrada o Salida.'}
                    </p>
                )}
            </div>

            {/* Historial (Parte 2) */}
            <div className="bg-white dark:bg-gray-800 p-4 sm:p-6 rounded-2xl shadow-lg border border-gray-200 dark:border-gray-700">
                <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-100 mb-4">{t('movements.history') ?? 'Historial'} ({movimientos.length})</h3>
                
                {/* ... (El renderizado del historial se mantiene igual) ... */}

                {isMobile ? (
                    <div className="space-y-3">
                        {movimientos.length === 0 ? (
                            <p className="text-gray-500 dark:text-gray-400">{t('movements.noMovements') ?? 'No hay movimientos aún.'}</p>
                        ) : (
                            movimientos.map((m) => (
                                <article
                                    key={m.id}
                                    className="p-3 rounded-lg border border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 shadow-sm"
                                    role="article"
                                    aria-label={`${m.tipo} - ${m.placa}`}
                                >
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <div className="text-sm font-medium text-gray-800 dark:text-gray-100">{m.placa}</div>
                                            <div className="text-xs text-gray-500 dark:text-gray-400">{new Date(m.createdAt).toLocaleDateString()}</div>
                                        </div>

                                        <div className="text-right">
                                            <div className={`inline-flex items-center px-3 py-1 rounded-full text-sm font-semibold ${m.tipo === 'Entrada' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-700 dark:text-emerald-100' : 'bg-rose-100 text-rose-800 dark:bg-rose-700 dark:text-rose-100'}`}>
                                                {m.tipo}
                                            </div>
                                            <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">{m.hora}</div>
                                        </div>
                                    </div>
                                </article>
                            ))
                        )}
                    </div>
                ) : (
                    // Desktop / tablet: tabla
                    <>
                        {movimientos.length === 0 ? (
                            <p className="text-gray-500 dark:text-gray-400">{t('movements.noMovements') ?? 'No hay movimientos aún.'}</p>
                        ) : (
                            <div className="overflow-x-auto rounded-md">
                                <table className="w-full min-w-[640px] table-auto border-collapse">
                                    <thead>
                                        <tr className="bg-slate-700 text-white">
                                            <th className="p-3 text-left text-sm font-medium">{t('movements.plate') ?? 'Placa'}</th>
                                            <th className="p-3 text-left text-sm font-medium">{t('movements.type') ?? 'Tipo'}</th>
                                            <th className="p-3 text-left text-sm font-medium">{t('movements.time') ?? 'Hora'}</th>
                                            <th className="p-3 text-left text-sm font-medium">{t('movements.date') ?? 'Fecha'}</th>
                                        </tr>
                                    </thead>

                                    <tbody>
                                        {movimientos.map((m, idx) => (
                                            <tr
                                                key={m.id}
                                                className={`${idx % 2 === 0 ? 'bg-white dark:bg-gray-900' : 'bg-gray-50 dark:bg-gray-800'} hover:bg-slate-50 dark:hover:bg-gray-700 transition`}
                                            >
                                                <td className="p-3 text-sm font-semibold text-gray-800 dark:text-gray-100">{m.placa}</td>
                                                <td className="p-3">
                                                    <span className={`px-3 py-1 rounded-full text-sm font-semibold ${m.tipo === 'Entrada' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-700 dark:text-emerald-100' : 'bg-rose-100 text-rose-800 dark:bg-rose-700 dark:text-rose-100'}`}>
                                                        {m.tipo}
                                                    </span>
                                                </td>
                                                <td className="p-3 text-sm text-gray-700 dark:text-gray-300">{m.hora}</td>
                                                <td className="p-3 text-sm text-gray-700 dark:text-gray-300">{new Date(m.createdAt).toLocaleDateString()}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </>
                )}
            </div>
        </div>
    );
}