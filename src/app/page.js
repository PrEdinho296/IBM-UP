'use client';
// VERSION v2026.05.11.0317 - floating save and topbar sync fix
import React, { useState, useEffect, Suspense, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { Plus, Trash2, Users, Menu, X, Activity, LayoutDashboard, Map, Home, ClipboardList, Star, Calendar, Clock, Copy, Check, MapPin, Loader2, Sun, Moon, ShieldCheck, UserMinus, Eye, Download, Upload, Power, Edit2, FileDown, ArrowLeft, LineChart as LineIcon, PieChart as PieIcon, AlertTriangle, Mail } from 'lucide-react';
import { XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, AreaChart, Area, BarChart, Bar, Legend } from 'recharts';
import { supabase } from '../lib/supabase';
import * as XLSX from 'xlsx';

const getLocalDate = () => {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
};

const safeStorageGet = (key) => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch (e) {
    console.warn('localStorage indisponível:', e);
  }
  return null;
};

const safeStorageSet = (key, value) => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
  } catch (e) {
    console.warn('Erro ao salvar no localStorage:', e);
  }
};

const safeStorageRemove = (key) => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
  } catch (e) {
    console.warn('Erro ao remover do localStorage:', e);
  }
};

const safeJsonParse = (str) => {
  if (!str) return null;
  try {
    return JSON.parse(str);
  } catch (e) {
    console.warn('JSON inválido no armazenamento local:', e);
    return null;
  }
};

const safeCopyToClipboard = (text) => {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
      return;
    }
  } catch {
    // Fallback abaixo
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    document.execCommand('copy');
    document.body.removeChild(textarea);
  } catch (e) {
    console.warn('Não foi possível copiar texto:', e);
  }
};

function ChurchAppWrapper() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#020617] flex items-center justify-center text-white italic font-bold text-xl animate-pulse">IBM-UP...</div>}>
      <ChurchMembershipSystem />
    </Suspense>
  );
}

function ChurchMembershipSystem() {
  const searchParams = useSearchParams();
  const [cellIdParam, setCellIdParam] = useState(null);
  const [currentBranch, setCurrentBranch] = useState(null);

  useEffect(() => {
    setCellIdParam(searchParams.get('cellId'));
    const branchParam = searchParams.get('branch');
    setCurrentBranch(branchParam ? branchParam.toUpperCase() : null);
  }, [searchParams]);

  const [darkMode, setDarkMode] = useState(true);
  const darkModeHydratedRef = useRef(false);

  useEffect(() => {
    const saved = safeStorageGet('ibm_up_dark_mode');
    if (saved !== null) {
      setDarkMode(saved === 'true');
    }
    darkModeHydratedRef.current = true;
  }, []);

  useEffect(() => {
    if (!darkModeHydratedRef.current) return;
    safeStorageSet('ibm_up_dark_mode', String(darkMode));
  }, [darkMode]);

  useEffect(() => {
    // Close sidebar by default on smaller screens
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setSidebarOpen(false);
    }
    
    // Suppress ResizeObserver errors that crash Next.js with Recharts
    const handleResizeObserverError = (e) => {
      if (e.message === 'ResizeObserver loop limit exceeded' || e.message === 'ResizeObserver loop completed with undelivered notifications.') {
        e.stopImmediatePropagation();
      }
    };
    window.addEventListener('error', handleResizeObserverError);
    return () => window.removeEventListener('error', handleResizeObserverError);
  }, []);
  
  const [rawMembers, setMembers] = useState([]);
  const [rawCells, setCells] = useState([]);
  const [rawSectors, setSectors] = useState([]);
  const [rawReports, setReports] = useState([]);
  const [branchConfigs, setBranchConfigs] = useState([]);

  // Derived state for multi-branch support
  const isBranchPrefix = (str, branchName) => (str || '').includes(`[${branchName}]`);
  
  // Derived states moved after state hooks to prevent TDZ ReferenceError
  const [attendance, setAttendance] = useState([]);
  const [selectedMeetingDate, setSelectedMeetingDate] = useState(null);
  const [selectedSundayDate, setSelectedSundayDate] = useState(null);
  const [isInitialized, setIsInitialized] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  const resolveDayOfWeek = (dayOfWeek) => {
    const normalized = (dayOfWeek || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .split('-')[0]
      .trim();
    const daysMap = { 'domingo': 0, 'segunda': 1, 'terca': 2, 'quarta': 3, 'quinta': 4, 'sexta': 5, 'sabado': 6 };
    return daysMap[normalized] ?? 3;
  };

  const getMeetingDates = (dayOfWeek, refDate = null) => {
    const targetDay = resolveDayOfWeek(dayOfWeek);
    const datesList = [];    let base = refDate ? new Date(refDate + 'T12:00:00') : new Date();
    if (isNaN(base.getTime())) base = new Date();
    
    // Se estivermos em um sábado e procurando domingo, ou similar, podemos querer olhar pra frente
    let current = new Date(base);
    
    // Ajustar para o dia da semana alvo mais próximo no passado
    let loops = 0;
    while (current.getDay() !== targetDay && loops < 7) {
      current.setDate(current.getDate() - 1);
      loops++;
    }

    for (let i = 0; i < 15; i++) {
      const year = current.getFullYear();
      const month = String(current.getMonth() + 1).padStart(2, '0');
      const day = String(current.getDate()).padStart(2, '0');
      datesList.unshift(`${year}-${month}-${day}`);
      current.setDate(current.getDate() - 7);
    }
    return datesList;
  };

  const getCurrentMonthMeetingDates = (dayOfWeek, refDate = null) => {
    const targetDay = resolveDayOfWeek(dayOfWeek);
    const datesList = [];    
    let base = refDate ? new Date(refDate + 'T12:00:00') : new Date();
    if (isNaN(base.getTime())) base = new Date();
    
    const targetMonth = base.getMonth();
    const targetYear = base.getFullYear();
    
    let current = new Date(targetYear, targetMonth, 1);
    while (current.getDay() !== targetDay) {
      current.setDate(current.getDate() + 1);
    }
    
    while (current.getMonth() === targetMonth) {
      const year = current.getFullYear();
      const month = String(current.getMonth() + 1).padStart(2, '0');
      const day = String(current.getDate()).padStart(2, '0');
      datesList.push(`${year}-${month}-${day}`);
      current.setDate(current.getDate() + 7);
    }
    
    return datesList;
  };

  const getMemberEngagement = (m, forceLatest = false) => {
    const cell = cells.find(c => c.id === m.cell_id);
    const cellDay = cell?.day_of_week || 'quarta';
    
    // Se estivermos no modo global (dashboard), ignoramos a data selecionada individualmente
    // e buscamos a data mais recente daquela célula específica.
    const targetCellDate = (selectedMeetingDate && !forceLatest) ? selectedMeetingDate : getMeetingDates(cellDay).pop();
    const targetSundayDate = (selectedSundayDate && !forceLatest) ? selectedSundayDate : getMeetingDates('domingo').pop();

    const isPresentCell = attendance.some(a => a.member_id === m.id && a.date === targetCellDate && a.status === 'P');
    const isPresentCult = attendance.some(a => a.member_id === m.id && a.date === targetSundayDate && a.status === 'P');

    return { isPresentCell, isPresentCult };
  };

  const getVisitorType = (m) => {
    if (m.status === 'manha' || m.status === 'noite' || m.status === 'sabado' || m.status === 'celula') {
      return m.status;
    }
    if (m.cell_id) return 'celula';
    return 'manha';
  };

  const getConsecutiveAbsences = (m, type) => {
    const dates = type === 'cell' 
      ? getMeetingDates(cells.find(c => c.id === m.cell_id)?.day_of_week || 'quarta')
      : getMeetingDates('domingo');
    
    // Pegar as últimas 3 datas
    const last3 = dates.slice(-3).reverse();
    if (last3.length < 3) return false;

    // Verificar se faltou em todas as 3
    return last3.every(d => {
      const att = attendance.find(a => a.member_id === m.id && a.date === d);
      return att?.status === 'F' || !att; // Se não tem registro, consideramos falta no contexto de alerta? 
      // Na verdade, se não tem registro o líder não lançou. Vamos considerar falta apenas se houver registro 'F'.
      // Mas o usuário quer alerta se o membro faltar. Se o líder não lançou, não sabemos.
      // Vamos considerar apenas registros 'F'.
    });
  };

  // Melhorado: Alerta se faltou 3 vezes seguidas (tem registro 'F' ou não tem registro 'P')
  const hasAbsenceAlert = (m) => {
    const checkConsecutive = (type) => {
      const dates = type === 'cell' 
        ? getMeetingDates(cells.find(c => c.id === m.cell_id)?.day_of_week || 'quarta')
        : getMeetingDates('domingo');
      
      const last3 = dates.slice(-3);
      if (last3.length < 3) return false;

      return last3.every(d => {
        const att = attendance.find(a => a.member_id === m.id && a.date === d);
        return att?.status === 'F'; // Apenas se o líder marcou explicitamente como falta
      });
    };

    return checkConsecutive('cell') || checkConsecutive('culto');
  };

  const getVisitorConsecutiveAttendances = (m) => {
    if (!m || !m.cell_id) return 0;
    const cell = cells.find(c => c.id === m.cell_id);
    if (!cell) return 0;
    const dates = getMeetingDates(cell.day_of_week);
    const reversedDates = [...dates].reverse();
    
    let count = 0;
    let startedCounting = false;

    for (const d of reversedDates) {
      const att = attendance.find(a => a.member_id === m.id && a.date === d);
      if (att?.status === 'P') {
        count++;
        startedCounting = true;
      } else if (att?.status === 'F') {
        break;
      } else {
        if (startedCounting) break;
      }
    }
    return count;
  };

  const formatDate = (dateString) => {
    if (!dateString || !dateString.includes('-')) return dateString;
    const [year, month, day] = dateString.split("-");
    return `${day}/${month}/${year}`;
  };

  const parseDate = (displayDate) => {
    if (!displayDate || !displayDate.includes('/')) return displayDate;
    const [day, month, year] = displayDate.split("/");
    return `${year}-${month}-${day}`;
  };
  const [filterSectorId, setFilterSectorId] = useState(null);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [loading, setLoading] = useState(true);
  const [isLeaderMode, setIsLeaderMode] = useState(false);
  const [isSectorMode, setIsSectorMode] = useState(false);
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [activeCell, setActiveCell] = useState(null);
  const [leaderCell, setLeaderCell] = useState(null);
  const [activeSector, setActiveSector] = useState(null);
  const [searchingCep, setSearchingCep] = useState(false);
  const [filterCellId, setFilterCellId] = useState(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [analyticsFilter, setAnalyticsFilter] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [timeFilter, setTimeFilter] = useState('Tudo');
  const [memberTypeFilter, setMemberTypeFilter] = useState('membros'); // 'membros', 'todos', 'oficiais', 'visitantes', 'consolidacao'
  const [selectedSectors, setSelectedSectors] = useState([]);
  const [historyRefDate, setHistoryRefDate] = useState(getLocalDate());

  const sectors = rawSectors
    .filter(s => {
      if (isSectorMode && activeSector) return s.id === activeSector.id;
      if (currentBranch) return isBranchPrefix(s.name, currentBranch);
      return !branchConfigs.some(b => isBranchPrefix(s.name, b.name));
    })
    .map(s => currentBranch ? { ...s, name: (s.name || '').replace(`[${currentBranch}] `, '').replace(`[${currentBranch}]`, '') } : s);
    
  const cells = rawCells.filter(c => {
    const sector = rawSectors.find(s => s.id === c.sector_id);
    if (isSectorMode && activeSector) {
      if (c.sector_id !== activeSector.id) return false;
    }
    if (currentBranch) return isBranchPrefix(sector?.name, currentBranch);
    return !branchConfigs.some(b => isBranchPrefix(sector?.name, b.name));
  });
  
  const members = rawMembers.filter(m => {
    if (!m.cell_id) {
      if (isSectorMode) return false;
      return !currentBranch;
    }
    const cell = cells.find(c => c.id === m.cell_id);
    return !!cell;
  });
  
  const reports = rawReports
    .filter(r => {
      if (currentBranch) return isBranchPrefix(r.notes, currentBranch);
      return !branchConfigs.some(b => isBranchPrefix(r.notes, b.name));
    })
    .map(r => currentBranch ? { ...r, notes: (r.notes || '').replace(`[${currentBranch}] `, '').replace(`[${currentBranch}]`, '') } : r);

  // Floating button drag state
  const [fabPos, setFabPos] = useState({ x: 0, y: 0 });
  const [isDraggingFab, setIsDraggingFab] = useState(false);
  const dragStart = useRef({ x: 0, y: 0, posX: 0, posY: 0, dragged: false });

  const onPointerDownFab = (e) => {
    dragStart.current = { x: e.clientX, y: e.clientY, posX: fabPos.x, posY: fabPos.y, dragged: false };
    setIsDraggingFab(true);
    try {
      if (e.currentTarget?.setPointerCapture) {
        e.currentTarget.setPointerCapture(e.pointerId);
      }
    } catch {
      // Ignora erro de pointer capture em navegadores touch antigos
    }
  };
  const onPointerMoveFab = (e) => {
    if (isDraggingFab) {
      const dx = e.clientX - dragStart.current.x;
      const dy = e.clientY - dragStart.current.y;
      if (Math.abs(dx) > 5 || Math.abs(dy) > 5) dragStart.current.dragged = true;
      setFabPos({ x: dragStart.current.posX + dx, y: dragStart.current.posY + dy });
    }
  };
  const onPointerUpFab = (e) => {
    setIsDraggingFab(false);
    try {
      if (e.currentTarget?.releasePointerCapture) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignora erro de releasePointerCapture
    }
  };
  const onClickFab = (e) => {
    if (dragStart.current.dragged) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    saveHistoryAttendance();
  };

  const [showMemberForm, setShowMemberForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [showCellForm, setShowCellForm] = useState(false);
  const [editingCellId, setEditingCellId] = useState(null);
  const [showSectorForm, setShowSectorForm] = useState(false);
  const [editingSectorId, setEditingSectorId] = useState(null);
  const [showQuickEntry, setShowQuickEntry] = useState(false);
  const [quickEntryForm, setQuickEntryForm] = useState({
    date: getLocalDate(),
    type: 'manha',
    total: '',
    visitors: '0',
    kids: '0',
    notes: ''
  });
  const [showReportForm, setShowReportForm] = useState(false);
  const [showLeaderConfig, setShowLeaderConfig] = useState(false);
  const [leaderConfigForm, setLeaderConfigForm] = useState({ email: '', password: '', day_of_week: 'quarta', meeting_time: '19:30' });
  const [selectedCellForConfig, setSelectedCellForConfig] = useState(null);

  const [memberForm, setMemberForm] = useState({
    name: '', email: '', phone: '', cell_id: '', status: 'active',
    cep: '', address: '', number: '', neighborhood: '', city: '',
    pl: false, ecc: false, bat: false, con: false,
    maturidade: false, ctl: false, ministerios: false, integracao: false, outros: false, membro_igreja: false,
    attended_cell: false, attended_cult: false
  });

  const [cellForm, setCellForm] = useState({ 
    name: '', sector_id: '', leader: '', leader_phone: '', 
    cep: '', address: '', number: '', neighborhood: '', city: '', 
    day_of_week: 'quarta', meeting_time: '19:30',
    login_email: '', login_password: ''
  });
  const [visitorForm, setVisitorForm] = useState({ 
    name: '', phone: '', email: '', cep: '', address: '', number: '', neighborhood: '', city: '', 
    ministerios: '', suggested_cell: null, visit_type: 'manha'
  });
  const [showVisitorModal, setShowVisitorModal] = useState(false);

  const findClosestCell = (cep, neighborhood) => {
    if (!cells.length) return null;
    
    // 1. Tentar por bairro exato (Maior Precisão)
    const byNeighborhood = cells.filter(c => c.neighborhood?.toLowerCase() === neighborhood?.toLowerCase());
    if (byNeighborhood.length > 0) return byNeighborhood[0];
    
    // 2. Tentar por distância numérica de CEP (Menor diferença absoluta)
    const visitorCepNum = parseInt(cep.replace(/\D/g, ''));
    let closest = cells[0];
    let minDiff = Infinity;

    cells.forEach(cell => {
      const cellCepNum = parseInt((cell.cep || '').replace(/\D/g, ''));
      if (!isNaN(cellCepNum)) {
        const diff = Math.abs(visitorCepNum - cellCepNum);
        if (diff < minDiff) {
          minDiff = diff;
          closest = cell;
        }
      }
    });

    return closest;
  };

  const handleVisitorCep = async (cep) => {
    if (cep.length === 8) {
      try {
        const res = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
        const data = await res.json();
        if (!data.erro) {
          const suggested = findClosestCell(cep, data.bairro);
          setVisitorForm({
            ...visitorForm, 
            cep,
            address: data.logradouro,
            neighborhood: data.bairro,
            city: data.localidade,
            suggested_cell: suggested
          });
        }
      } catch (err) {
        console.error("Erro ao buscar CEP", err);
      }
    }
  };
  const [authForm, setAuthForm] = useState({ email: '', password: '', newPassword: '' });
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [isRecoveringPassword, setIsRecoveringPassword] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [showResetForm, setShowResetForm] = useState(false);

  const currentBranchPastor = branchConfigs.find(b => session?.user?.email?.toLowerCase() === b.pastor_email?.toLowerCase());
  const isBranchPastor = !!currentBranchPastor;

  useEffect(() => {
    if (isBranchPastor && currentBranch !== currentBranchPastor.name) {
      const newUrl = new URL(window.location.href);
      newUrl.searchParams.set('branch', currentBranchPastor.name.toLowerCase());
      window.location.href = newUrl.toString();
    }
  }, [isBranchPastor, currentBranch, currentBranchPastor]);

  useEffect(() => {
    let isMounted = true;
    // Garante que a tela "IBM-UP..." nunca fique travada se o getSession demorar ou falhar no celular
    const authTimeout = setTimeout(() => {
      if (isMounted) setAuthLoading(false);
    }, 6000);

    try {
      supabase.auth
        .getSession()
        .then((res) => {
          if (!isMounted) return;
          setSession(res?.data?.session ?? null);
        })
        .catch((err) => {
          console.error('Erro ao recuperar sessão:', err);
        })
        .finally(() => {
          clearTimeout(authTimeout);
          if (isMounted) setAuthLoading(false);
        });
    } catch (err) {
      console.error('Erro síncrono ao iniciar sessão:', err);
      clearTimeout(authTimeout);
      if (isMounted) setAuthLoading(false);
    }

    let authSubscription = null;
    try {
      const { data } = supabase.auth.onAuthStateChange((_event, session) => {
        if (isMounted) setSession(session);
      });
      authSubscription = data?.subscription || null;
    } catch (err) {
      console.error('Erro ao registrar listener de autenticação:', err);
    }

    // Check for leader session in localStorage (com proteção contra JSON corrompido ou bloqueio)
    const savedLeader = safeStorageGet('ibm_up_leader_cell');
    if (savedLeader) {
      const cell = safeJsonParse(savedLeader);
      if (cell && cell.id) {
        setLeaderCell(cell);
        setActiveCell(cell);
        setIsLeaderMode(true);
        setActiveTab('leader-members');
        
        const dates = getMeetingDates(cell.day_of_week);
        if (dates.length > 0) setSelectedMeetingDate(dates[dates.length - 1]);
        
        const sundayDates = getMeetingDates('domingo');
        if (sundayDates.length > 0) setSelectedSundayDate(sundayDates[sundayDates.length - 1]);
      } else {
        safeStorageRemove('ibm_up_leader_cell');
      }
    }

    // Check for sector session in localStorage (com proteção contra JSON corrompido ou bloqueio)
    const savedSector = safeStorageGet('ibm_up_sector');
    if (savedSector) {
      const sector = safeJsonParse(savedSector);
      if (sector && sector.id) {
        setActiveSector(sector);
        setIsSectorMode(true);
        setActiveTab('dashboard');
      } else {
        safeStorageRemove('ibm_up_sector');
      }
    }

    // Inscrição em Tempo Real para Atualizações do Pastor (protegida para WebViews sem WebSocket)
    let attendanceChannel = null;
    try {
      if (typeof WebSocket !== 'undefined') {
        attendanceChannel = supabase
          .channel('schema-db-changes')
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'cell_attendance' },
            (payload) => {
              console.log('Real-time Attendance:', payload);
              // Atualizar apenas o item alterado ou recarregar tudo
              if (payload.eventType === 'INSERT') {
                setAttendance(prev => [...prev, payload.new]);
              } else if (payload.eventType === 'UPDATE') {
                setAttendance(prev => prev.map(a => a.id === payload.new.id ? payload.new : a));
              } else if (payload.eventType === 'DELETE') {
                setAttendance(prev => prev.filter(a => a.id !== payload.old.id));
              }
            }
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'reports' },
            (payload) => {
              console.log('Real-time Reports:', payload);
              fetchReports(); // Recarrega os relatórios consolidados
            }
          )
          .subscribe();
      }
    } catch (err) {
      console.warn('Realtime indisponível neste navegador:', err);
    }

    return () => {
      isMounted = false;
      clearTimeout(authTimeout);
      try { authSubscription?.unsubscribe(); } catch {}
      try { if (attendanceChannel) supabase.removeChannel(attendanceChannel); } catch {}
    };
  }, []);

  useEffect(() => {
    if (isLeaderMode) {
      if (activeCell?.day_of_week) {
        const dates = getMeetingDates(activeCell.day_of_week);
        if (dates.length > 0) {
          if (!selectedMeetingDate || !dates.includes(selectedMeetingDate)) {
            setSelectedMeetingDate(dates[dates.length - 1]);
          }
        }
      }
      const sundayDates = getMeetingDates('domingo');
      if (sundayDates.length > 0) {
        if (!selectedSundayDate || !sundayDates.includes(selectedSundayDate)) {
          setSelectedSundayDate(sundayDates[sundayDates.length - 1]);
        }
      }
    }
  }, [activeCell?.day_of_week, isLeaderMode]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthLoading(true);
    
    try {
      // Garantir que começamos do zero (limpa qualquer rastro de login anterior)
      try {
        await supabase.auth.signOut();
      } catch (signOutErr) {
        console.warn('Aviso ao limpar sessão anterior:', signOutErr);
      }
      safeStorageRemove('ibm_up_leader_cell');
      setLeaderCell(null);
      
      const sectorData = sectors.find(s => 
        s.login_email && authForm.email && 
        s.login_email.toLowerCase() === authForm.email.toLowerCase() && 
        s.login_password === authForm.password
      );

      const isSectorLink = searchParams.get('sectorLogin') === 'true';

      // Se acessou pelo link de setor e as credenciais batem com setor, entra direto!
      if (sectorData && isSectorLink) {
        setActiveSector(sectorData);
        setIsSectorMode(true);
        setActiveTab('dashboard');
        safeStorageSet('ibm_up_sector', JSON.stringify(sectorData));
        alert(`Bem-vindo, Líder do setor ${sectorData.name}!`);
        return;
      }

      // 1. Tentar Login Administrativo (Pastor / Líder de Célula)
      const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
        email: authForm.email,
        password: authForm.password,
      });

      if (!authError && authData?.session) {
        // Se ele também é líder de setor, mas não usou o link de setor, damos a escolha:
        if (sectorData && !isSectorLink) {
          const querSetor = window.confirm(`Identificamos que você é Líder do Setor ${sectorData.name} e também possui acesso de Célula.\n\nDeseja acessar o painel do SETOR?\n(Clique em OK para Setor, ou Cancelar para acessar como Pastor/Célula)`);
          if (querSetor) {
            setActiveSector(sectorData);
            setIsSectorMode(true);
            setActiveTab('dashboard');
            safeStorageSet('ibm_up_sector', JSON.stringify(sectorData));
            return;
          }
        }
        return;
      }

      // 2. Tentar Login de Setor genérico (se falhou no Supabase)
      if (sectorData) {
        setActiveSector(sectorData);
        setIsSectorMode(true);
        setActiveTab('dashboard');
        safeStorageSet('ibm_up_sector', JSON.stringify(sectorData));
        alert(`Bem-vindo, Líder do setor ${sectorData.name}!`);
        return;
      }

      // 3. Tentar Login de Líder (Tabela cells)
      const cellData = cells.find(c => 
        (c.login_email && authForm.email && 
         c.login_email.toLowerCase() === authForm.email.toLowerCase() && 
         c.login_password === authForm.password) ||
        (c.trainee_login_email && authForm.email && 
         c.trainee_login_email.toLowerCase() === authForm.email.toLowerCase() && 
         c.trainee_login_password === authForm.password)
      );

      if (cellData) {
        const isTrainee = cellData.trainee_login_email && authForm.email && 
                         cellData.trainee_login_email.toLowerCase() === authForm.email.toLowerCase();
        
        const leaderData = { ...cellData, isTraineeLogin: isTrainee };
        setLeaderCell(leaderData);
        setActiveCell(leaderData);
        setIsLeaderMode(true);
        setActiveTab('leader-members');
        safeStorageSet('ibm_up_leader_cell', JSON.stringify(leaderData));
        
        const dates = getMeetingDates(cellData.day_of_week);
        if (dates.length > 0) setSelectedMeetingDate(dates[dates.length - 1]);
        
        const sundayDates = getMeetingDates('domingo');
        if (sundayDates.length > 0) setSelectedSundayDate(sundayDates[sundayDates.length - 1]);
        
        alert(`Bem-vindo, ${isTrainee ? 'Líder em Treinamento' : 'Líder'} da célula ${cellData.name}!`);
      } else {
        alert('Credenciais inválidas. Verifique o e-mail e senha.');
      }
    } catch (err) {
      console.error('Erro ao realizar login:', err);
      alert('Erro de conexão ao tentar entrar. Verifique sua internet e tente novamente.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await supabase.auth.signOut();
    } catch (err) {
      console.warn('Erro ao encerrar sessão no Supabase:', err);
    }
    setSession(null);
    setLeaderCell(null);
    setIsLeaderMode(false);
    setActiveCell(null);
    setActiveSector(null);
    setIsSectorMode(false);
    safeStorageRemove('ibm_up_leader_cell');
    safeStorageRemove('ibm_up_sector');
    
    // Redirecionar para a página limpa (sem parâmetros de URL) para evitar entrar no modo líder público
    window.location.href = window.location.origin + window.location.pathname;
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    const { error } = await supabase.auth.updateUser({ password: authForm.newPassword });
    if (error) alert('Erro ao alterar senha: ' + error.message);
    else {
      // Se estiver no modo de recuperação, precisamos atualizar também na tabela cells
      const user = (await supabase.auth.getUser()).data.user;
      if (user?.email) {
        await supabase.from('cells').update({ login_password: authForm.newPassword }).eq('login_email', user.email);
        await supabase.from('cells').update({ trainee_login_password: authForm.newPassword }).eq('trainee_login_email', user.email);
      }
      
      alert('Senha alterada com sucesso! Você já pode logar.');
      setIsChangingPassword(false);
      setShowResetForm(false);
      setAuthForm({ ...authForm, newPassword: '' });
      // Limpar a URL
      window.location.href = currentBranch ? window.location.origin + window.location.pathname + '?branch=' + currentBranch.toLowerCase() : window.location.origin + window.location.pathname;
    }
  };

  const handleForgotPassword = async (e) => {
    e.preventDefault();
    if (!recoveryEmail) return;
    
    const { error } = await supabase.auth.resetPasswordForEmail(recoveryEmail, {
      redirectTo: window.location.origin + window.location.pathname + (currentBranch ? '?branch=' + currentBranch.toLowerCase() + '&mode=reset' : '?mode=reset'),
    });
    
    if (error) {
      alert('Erro ao enviar e-mail: ' + error.message);
    } else {
      alert('E-mail de recuperação enviado! Verifique sua caixa de entrada.');
      setIsRecoveringPassword(false);
    }
  };
  const [sectorForm, setSectorForm] = useState({ name: '', login_email: '', login_password: '' });
  const [showBranchForm, setShowBranchForm] = useState(false);
  const [branchForm, setBranchForm] = useState({ name: '', pastor_email: '' });
  const [reportForm, setReportForm] = useState({ 
    date: getLocalDate(), 
    morning_people: 0, morning_visitors: 0, morning_kids: 0,
    night_people: 0, night_visitors: 0, night_kids: 0,
    notes: '' 
  });

  useEffect(() => {
    let isMounted = true;
    // Failsafe para garantir que o aplicativo nunca fique preso na tela inicial "IBM-UP..."
    const initTimeout = setTimeout(() => {
      if (isMounted) setIsInitialized(true);
    }, 10000);

    const initFetch = async () => {
      try {
        // Detectar modo de recuperação
        const urlParams = new URLSearchParams(window.location.search);
        if (urlParams.get('mode') === 'reset' || window.location.hash.includes('type=recovery')) {
          setShowResetForm(true);
        }

        const cellId = urlParams.get('cellId') || cellIdParam;
        
        const fetchedData = await fetchData();
        if (!isMounted) return;

        // Sincronizar célula do localStorage com dados mais recentes
        if (fetchedData?.cells) {
          const savedLeader = safeStorageGet('ibm_up_leader_cell');
          if (savedLeader && !cellId) {
            const parsedSaved = safeJsonParse(savedLeader);
            if (parsedSaved?.id) {
              const freshCell = fetchedData.cells.find(c => String(c.id) === String(parsedSaved.id));
              if (freshCell) {
                const updatedLeader = { ...freshCell, isTraineeLogin: parsedSaved.isTraineeLogin };
                setLeaderCell(updatedLeader);
                setActiveCell(updatedLeader);
                safeStorageSet('ibm_up_leader_cell', JSON.stringify(updatedLeader));
              }
            }
          }
        }
        
        if (cellId && fetchedData?.cells) {
          const cell = fetchedData.cells.find(c => String(c.id) === String(cellId));
          if (cell) {
            setActiveCell(cell);
            const dates = getMeetingDates(cell.day_of_week);
            if (dates.length > 0) setSelectedMeetingDate(dates[dates.length - 1]);
            
            const sundayDates = getMeetingDates('domingo');
            if (sundayDates.length > 0) setSelectedSundayDate(sundayDates[sundayDates.length - 1]);
            // Não ativamos mais o modo líder automaticamente via URL.
            // O usuário deve logar ou clicar em "Primeiro Acesso" na tela de login.
          }
        } else {
          // Se não for modo líder, inicializar datas padrão para o Pastor ver alertas/dashboard
          const sundayDates = getMeetingDates('domingo');
          if (sundayDates.length > 0) setSelectedSundayDate(sundayDates[sundayDates.length - 1]);
        }
      } catch (err) {
        console.error('Erro na inicialização do app:', err);
      } finally {
        clearTimeout(initTimeout);
        if (isMounted) setIsInitialized(true);
      }
    };
    initFetch();

    return () => {
      isMounted = false;
      clearTimeout(initTimeout);
    };
  }, [cellIdParam]);

  async function fetchReports() {
    try {
      const { data: r } = await supabase.from('reports').select('*').order('date', { ascending: false });
      if (r) setReports(r);
    } catch (err) {
      console.error("Erro ao buscar relatórios", err);
    }
  }

  async function fetchData() {
    setLoading(true);
    try {
      const queriesPromise = Promise.allSettled([
        supabase.from('sectors').select('*').order('name'),
        supabase.from('cells').select('*').order('name'),
        supabase.from('members').select('*').order('name'),
        supabase.from('reports').select('*').order('date', { ascending: false }),
        supabase.from('cell_attendance').select('*').order('date', { ascending: false }),
        supabase.from('branch_configs').select('*').order('name'),
      ]);

      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Tempo esgotado ao carregar dados')), 10000)
      );

      const results = await Promise.race([queriesPromise, timeoutPromise]);
      const getVal = (res) => (res && res.status === 'fulfilled' ? res.value?.data : null);

      const s = getVal(results[0]);
      const c = getVal(results[1]);
      const m = getVal(results[2]);
      const r = getVal(results[3]);
      const att = getVal(results[4]);
      const bc = getVal(results[5]);

      if (s) setSectors(s);
      if (c) setCells(c);
      if (m) setMembers(m);
      if (r) setReports(r);
      if (att) setAttendance(att);
      if (bc) setBranchConfigs(bc);

      return { sectors: s, cells: c, members: m, reports: r, attendance: att, branchConfigs: bc };
    } catch (err) {
      console.error("Erro ao buscar dados", err);
      return null;
    } finally {
      setLoading(false);
    }
  };

  const handleCepSearch = async (cep, type) => {
    const cleanCep = cep.replace(/\D/g, '');
    if (cleanCep.length !== 8) return;
    setSearchingCep(true);
    try {
      const response = await fetch(`https://viacep.com.br/ws/${cleanCep}/json/`);
      const data = await response.json();
      if (!data.erro) {
        if (type === 'member') setMemberForm(prev => ({ ...prev, address: data.logradouro || '', neighborhood: data.bairro || '', city: data.localidade || '' }));
        else setCellForm(prev => ({ ...prev, address: data.logradouro || '', neighborhood: data.bairro || '', city: data.localidade || '' }));
      }
    } catch (error) { console.error(error); } finally { setSearchingCep(false); }
  };

  const toggleAttendance = async (memberId, type) => {
    const member = members.find(m => m.id === memberId);
    if (!member) return;
    
    // Identificar a data correta
    let currentMeetingDate;
    if (type === 'attended_cell') {
      currentMeetingDate = selectedMeetingDate || (activeCell ? getMeetingDates(activeCell.day_of_week).pop() : null);
    } else {
      currentMeetingDate = selectedSundayDate || getMeetingDates('domingo').pop();
    }
    
    if (!currentMeetingDate) return;

    // Verificar status atual na data
    const existing = attendance.find(a => a.member_id === memberId && a.date === currentMeetingDate);
    const isCurrentlyPresent = existing?.status === 'P';
    const newValue = !isCurrentlyPresent;
    
    // Atualiza estado local do membro (para compatibilidade legada se necessário)
    setMembers(prev => prev.map(m => m.id === memberId ? { ...m, [type]: newValue } : m));
    
    // Payload para o histórico
    const payload = { 
      member_id: memberId, 
      cell_id: member.cell_id, 
      date: currentMeetingDate, 
      status: newValue ? 'P' : 'F' 
    };
    
    // Atualiza estado local da frequência
    setAttendance(prev => {
      const other = prev.filter(a => !(a.member_id === memberId && a.date === currentMeetingDate));
      return [...other, { ...payload, id: existing?.id || Date.now() }];
    });
    
    await supabase.from('cell_attendance').upsert([payload], { onConflict: 'member_id,date' });
    
    // Também atualizamos o booleano no membro para o painel simplificado
    await supabase.from('members').update({ [type]: newValue }).eq('id', memberId);
  };

  const [pendingAttendance, setPendingAttendance] = useState([]);
  const [isSavingAttendance, setIsSavingAttendance] = useState(false);

  const toggleHistoryAttendance = (memberId, cellId, date) => {
    const existing = attendance.find(a => a.member_id === memberId && a.date === date);
    let nextStatus = 'P';
    if (existing?.status === 'P') nextStatus = 'F';
    else if (existing?.status === 'F') nextStatus = null;

    // Atualiza localmente para feedback imediato
    if (nextStatus) {
      const payload = { member_id: memberId, cell_id: cellId, date, status: nextStatus };
      setAttendance(prev => {
        const other = prev.filter(a => !(a.member_id === memberId && a.date === date));
        return [...other, { ...payload, id: existing?.id || `temp-${Date.now()}` }];
      });
      // Adiciona aos pendentes
      setPendingAttendance(prev => {
        const other = prev.filter(p => !(p.member_id === memberId && p.date === date));
        return [...other, payload];
      });
    } else {
      setAttendance(prev => prev.filter(a => !(a.member_id === memberId && a.date === date)));
      // Adiciona exclusão pendente (status null significa deletar)
      setPendingAttendance(prev => {
        const other = prev.filter(p => !(p.member_id === memberId && p.date === date));
        return [...other, { member_id: memberId, cell_id: cellId, date, status: null }];
      });
    }
  };

  const saveHistoryAttendance = async () => {
    if (pendingAttendance.length === 0) return;
    setIsSavingAttendance(true);
    try {
      const toUpsert = pendingAttendance.filter(p => p.status !== null);
      const toDelete = pendingAttendance.filter(p => p.status === null);

      if (toUpsert.length > 0) {
        const { error } = await supabase.from('cell_attendance').upsert(toUpsert, { onConflict: 'member_id,date' });
        if (error) throw error;
      }

      for (const item of toDelete) {
        const { error } = await supabase.from('cell_attendance').delete().match({ member_id: item.member_id, date: item.date });
        if (error) throw error;
      }

      setPendingAttendance([]);
      alert('Alterações salvas com sucesso e sincronizadas com o Pastor!');
    } catch (err) {
      console.error('Erro ao salvar frequência:', err);
      alert('Erro ao salvar: ' + err.message);
    } finally {
      setIsSavingAttendance(false);
    }
  };

  const addMember = async () => {
    const cId = isLeaderMode ? activeCell?.id : memberForm.cell_id;
    if (!memberForm.name) return;

    // Enviar APENAS os campos válidos da tabela members
    // TODOS estes campos são BOOLEAN no banco (verificado via schema)
    const booleanFields = [
      'pl', 'ecc', 'bat', 'con', 'maturidade', 'ctl',
      'integracao', 'outros', 'attended_cell', 'attended_cult',
      'ministerios'
    ];
    const textFields = [
      'name', 'email', 'phone', 'status',
      'cep', 'address', 'number', 'neighborhood', 'city'
    ];
    const finalData = { cell_id: cId ? Number(cId) : null };
    textFields.forEach(field => {
      const val = memberForm[field];
      // Enviar null para campos vazios (compatível com o schema do Supabase)
      finalData[field] = (val && val.toString().trim() !== '') ? val : null;
    });
    // Garantir que name nunca seja null
    finalData.name = memberForm.name || '';
    finalData.status = memberForm.status || 'active';
    booleanFields.forEach(field => {
      // Converter qualquer valor para boolean puro (evita "" que quebra o Supabase)
      finalData[field] = !!memberForm[field];
    });

    console.log('Dados enviados ao Supabase:', JSON.stringify(finalData, null, 2));

    if (editingId) {
      const { data, error } = await supabase.from('members').update(finalData).eq('id', editingId).select();
      if (error) {
        console.error('Erro ao atualizar membro:', error);
        alert('Erro ao salvar alterações: ' + (error.message || error.details || JSON.stringify(error)));
        return;
      }
      if (data) {
        setMembers(prev => prev.map(m => m.id === editingId ? data[0] : m));
        setEditingId(null);
        setMemberForm({ name: '', email: '', phone: '', cell_id: '', status: 'active', cep: '', address: '', number: '', neighborhood: '', city: '', pl: false, ecc: false, bat: false, con: false, maturidade: false, ctl: false, ministerios: false, integracao: false, outros: false, membro_igreja: false, attended_cell: false, attended_cult: false });
        setShowMemberForm(false);
      }
    } else {
      const { data, error } = await supabase.from('members').insert([finalData]).select();
      if (error) {
        console.error('Erro ao inserir membro:', error);
        alert('Erro ao criar membro: ' + (error.message || error.details || JSON.stringify(error)));
        return;
      }
      if (data) {
        setMembers(prev => [...prev, data[0]]);
        setMemberForm({ name: '', email: '', phone: '', cell_id: '', status: 'active', cep: '', address: '', number: '', neighborhood: '', city: '', pl: false, ecc: false, bat: false, con: false, maturidade: false, ctl: false, ministerios: false, integracao: false, outros: false, membro_igreja: false, attended_cell: false, attended_cult: false });
        setShowMemberForm(false);
      }
    }
  };

  const addCell = async () => {
    if (!cellForm.name || !cellForm.sector_id) return;

    // Remover campos que não devem ser enviados na atualização/inserção
    const { id, created_at, ...payload } = cellForm;

    if (editingCellId) {
      const { data, error } = await supabase.from('cells').update(payload).eq('id', editingCellId).select();
      if (error) {
        console.error('Erro ao atualizar célula:', error);
        alert('Erro ao salvar alterações na célula');
        return;
      }
      if (data) {
        setCells(prev => prev.map(c => c.id === editingCellId ? data[0] : c));
        setEditingCellId(null);
        setCellForm({ name: '', sector_id: '', leader: '', leader_phone: '', cep: '', address: '', number: '', neighborhood: '', city: '', day_of_week: 'quarta', meeting_time: '19:30', login_email: '', login_password: '' });
        setShowCellForm(false);
      }
    } else {
      const { data, error } = await supabase.from('cells').insert([payload]).select();
      if (error) {
        console.error('Erro ao criar célula:', error);
        alert('Erro ao criar nova célula');
        return;
      }
      if (data) {
        setCells(prev => [...prev, data[0]]);
        setCellForm({ name: '', sector_id: '', leader: '', leader_phone: '', cep: '', address: '', number: '', neighborhood: '', city: '', day_of_week: 'quarta', meeting_time: '19:30', login_email: '', login_password: '' });
        setShowCellForm(false);
      }
    }
  };

  const saveLeaderConfig = async (e) => {
    e.preventDefault();
    const isTraineeMode = searchParams.get('role') === 'trainee';
    const cellId = leaderCell?.id || activeCell?.id || selectedCellForConfig?.id;
    if (!cellId) {
      alert('Por favor, selecione uma célula ou setor.');
      return;
    }
    if (!leaderConfigForm.email || !leaderConfigForm.password) {
      alert('Por favor, preencha o e-mail e a senha.');
      return;
    }

    if (selectedCellForConfig?.isSector) {
      const payload = {
        login_email: leaderConfigForm.email,
        login_password: leaderConfigForm.password
      };
      
      const { error } = await supabase.from('sectors').update(payload).eq('id', cellId);
      if (error) {
        alert('Erro ao salvar configuração do setor: ' + error.message);
      } else {
        try {
          await supabase.auth.signUp({
            email: leaderConfigForm.email,
            password: leaderConfigForm.password,
          });
        } catch(e) {}
        alert('Acesso do Setor configurado com sucesso! Agora use seu e-mail e senha na tela inicial.');
        setShowLeaderConfig(false);
        setSelectedCellForConfig(null);
        fetchData();
      }
      return;
    }

    const payload = isTraineeMode ? {
      trainee_login_email: leaderConfigForm.email,
      trainee_login_password: leaderConfigForm.password,
      trainee_leader_name: leaderConfigForm.name || ''
    } : {
      login_email: leaderConfigForm.email,
      login_password: leaderConfigForm.password,
      day_of_week: leaderConfigForm.day_of_week,
      meeting_time: leaderConfigForm.meeting_time
    };

    const { error } = await supabase
      .from('cells')
      .update(payload)
      .eq('id', cellId);

    if (error) {
      alert('Erro ao salvar configuração: ' + error.message);
    } else {
      // Tentar criar o usuário no Supabase Auth para permitir recuperação de senha futura
      await supabase.auth.signUp({
        email: leaderConfigForm.email,
        password: leaderConfigForm.password,
      });

      alert('Acesso configurado com sucesso! Agora use seu e-mail e senha para entrar.');
      setShowLeaderConfig(false);
      setSelectedCellForConfig(null);
      // Atualizar o estado local
      const targetCell = activeCell || selectedCellForConfig;
      const updatedCell = { ...targetCell, ...payload };
      if (leaderCell) setLeaderCell(updatedCell);
      setActiveCell(updatedCell);
      // Recarregar dados para garantir que a lista de células esteja atualizada
      fetchData();
    }
  };

  const addVisitor = async (e) => {
    e.preventDefault();
    if (!visitorForm.name) return;
    
    const finalCellId = visitorForm.suggested_cell?.id || (isLeaderMode && activeCell ? activeCell.id : null);

    const payload = {
      name: visitorForm.name,
      phone: visitorForm.phone || null,
      email: visitorForm.email || null,
      cep: visitorForm.cep || null,
      address: visitorForm.address || null,
      number: visitorForm.number || null,
      neighborhood: visitorForm.neighborhood || null,
      city: visitorForm.city || null,
      ministerios: !!visitorForm.ministerios,
      cell_id: finalCellId,
      status: visitorForm.visit_type || 'manha',
      outros: true,
      attended_cult: true 
    };

    const { data, error } = await supabase.from('members').insert([payload]).select();
    if (error) {
      console.error('Erro ao registrar visitante:', error);
      alert('Erro ao registrar visitante');
    } else if (data) {
      setMembers(prev => [...prev, data[0]]);
      setVisitorForm({ 
        name: '', phone: '', email: '', cep: '', address: '', number: '', neighborhood: '', city: '', 
        ministerios: '', suggested_cell: null, visit_type: 'manha'
      });
      setShowVisitorModal(false);
      alert('Visitante registrado com sucesso e conectado à célula!');
    }
  };

  const exportToExcel = () => {
    const header = "NOME;TELEFONE;CELULA;DISCIPULADOR;CURSOS;STATUS CULTO;STATUS CELULA;ENGAJAMENTO\n";
    const rows = filteredMembers.map(m => {
      const { isPresentCell, isPresentCult } = getMemberEngagement(m);
      const cellName = cells.find(c => c.id === m.cell_id)?.name || 'Sem Célula';
      const eng = isPresentCell && isPresentCult ? 'AMBOS' :
        isPresentCell ? 'SÓ CÉLULA' :
          isPresentCult ? 'SÓ CULTO' : 'INATIVO';

      const courses = [
        m.ecc && 'ECC', m.bat && 'BAT', m.integracao && 'FCC', m.con && 'CON',
        m.maturidade && 'TMC', m.ctl && 'MSD', m.pl && 'PL'
      ].filter(Boolean).join(', ');

      return `${m.name};${m.phone || ''};${cellName};${m.ministerios ? 'SIM' : 'NÃO'};${courses};${isPresentCult ? 'PRESENTE' : 'FALTOU'};${isPresentCell ? 'PRESENTE' : 'FALTOU'};${eng}`;
    }).join('\n');

    const blob = new Blob(["\ufeff" + header + rows], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute("download", `RELATORIO_IBM-UP_${new Date().toLocaleDateString('pt-BR').replace(/\//g, '-')}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const addSector = async () => {
    if (!sectorForm.name) return;
    const nameToSave = currentBranch ? (sectorForm.name.startsWith(`[${currentBranch}]`) ? sectorForm.name : `[${currentBranch}] ${sectorForm.name}`) : sectorForm.name;
    const payload = { 
      name: nameToSave, 
      login_email: sectorForm.login_email || null, 
      login_password: sectorForm.login_password || null 
    };

    if (editingSectorId) {
      const { data, error } = await supabase.from('sectors').update(payload).eq('id', editingSectorId).select();
      if (error) {
        alert('Erro ao atualizar setor');
        return;
      }
      if (data) {
        setSectors(prev => prev.map(s => s.id === editingSectorId ? data[0] : s));
        setSectorForm({ name: '', login_email: '', login_password: '' });
        setEditingSectorId(null);
        setShowSectorForm(false);
      }
    } else {
      const { data, error } = await supabase.from('sectors').insert([payload]).select();
      if (error) {
        alert('Erro ao criar setor no banco de dados: ' + error.message + '\n\n(Verifique se você criou as colunas login_email e login_password no Supabase conforme instruído)');
        return;
      }
      if (data) {
        setSectors(prev => [...prev, data[0]]);
        setSectorForm({ name: '', login_email: '', login_password: '' });
        setShowSectorForm(false);
      }
    }
  };

  const addBranch = async (e) => {
    e.preventDefault();
    if (!branchForm.name || !branchForm.pastor_email) return;
    const { data, error } = await supabase.from('branch_configs').insert([{ 
      name: branchForm.name.toUpperCase().trim(),
      pastor_email: branchForm.pastor_email.toLowerCase().trim()
    }]).select();
    
    if (error) {
      alert('Erro ao criar filial: ' + error.message);
    } else if (data) {
      setBranchConfigs(prev => [...prev, data[0]]);
      setBranchForm({ name: '', pastor_email: '' });
      setShowBranchForm(false);
    }
  };

  const addReport = async () => {
    const pM = Number(reportForm.morning_people || 0);
    const vM = Number(reportForm.morning_visitors || 0);
    const kM = Number(reportForm.morning_kids || 0);
    const pN = Number(reportForm.night_people || 0);
    const vN = Number(reportForm.night_visitors || 0);
    const kN = Number(reportForm.night_kids || 0);

    const totalMembers = pM + pN;
    const totalVisitors = vM + vN;
    const totalKids = kM + kN;
    const grandTotal = totalMembers + totalVisitors + totalKids;

    const detailedNotes = `[MANHÃ: P:${pM}, V:${vM}, C:${kM}] [NOITE: P:${pN}, V:${vN}, C:${kN}] ${reportForm.notes}`;
    const finalNotes = currentBranch ? `[${currentBranch}] ${detailedNotes}` : detailedNotes;

    const payload = {
      date: reportForm.date,
      members: totalMembers,
      visitors: totalVisitors,
      frequenters: totalKids,
      total: grandTotal,
      notes: finalNotes
    };

    // Verificar se já existe registro para esta data E ramo
    const { data: dbExisting } = await supabase.from('reports').select('*').eq('date', reportForm.date);
    let existing = null;
    if (dbExisting && dbExisting.length > 0) {
      existing = dbExisting.find(r => currentBranch ? (r.notes || '').includes(`[${currentBranch}]`) : !(r.notes || '').match(/\[.*?\]/));
    }
    
    if (existing) {
      const { data: updated } = await supabase.from('reports').update(payload).eq('id', existing.id).select();
      if (updated) {
        setReports(prev => prev.map(r => r.id === existing.id ? updated[0] : r));
      }
    } else {
      const { data: inserted } = await supabase.from('reports').insert([payload]).select();
      if (inserted) {
        setReports(prev => [inserted[0], ...prev]);
      }
    }

    setReportForm({ 
      date: getLocalDate(), 
      morning_people: 0, morning_visitors: 0, morning_kids: 0,
      night_people: 0, night_visitors: 0, night_kids: 0,
      notes: '' 
    });
    setShowReportForm(false);
  };

  const deleteItem = async (table, id) => {
    if (!confirm('Tem certeza?')) return;
    const { error } = await supabase.from(table).delete().eq('id', id);
    if (!error) {
      if (table === 'members') setMembers(prev => prev.filter(m => m.id !== id));
      if (table === 'cells') setCells(prev => prev.filter(c => c.id !== id));
      if (table === 'sectors') setSectors(prev => prev.filter(s => s.id !== id));
      if (table === 'reports') setReports(prev => prev.filter(r => r.id !== id));
      if (table === 'branch_configs') setBranchConfigs(prev => prev.filter(b => b.id !== id));
    }
  };

  const stats = React.useMemo(() => {
    return members.reduce((acc, m) => {
      if (isLeaderMode && activeCell && m.cell_id !== activeCell?.id) return acc;
      const { isPresentCell, isPresentCult } = getMemberEngagement(m, !isLeaderMode);
      
      if (m.outros) {
        acc.visitors++;
      } else {
        acc.total++;
        if (isPresentCell && isPresentCult) acc.both++;
        else if (isPresentCell && !isPresentCult) acc.onlyCell++;
        else if (!isPresentCell && isPresentCult) {
          acc.onlyCulto++;
          acc.onlyCult++;
        }
        else acc.none++;

        if (!isPresentCult) {
          acc.absentCulto++;
          acc.absentCult++;
        }
        if (!isPresentCell) acc.absentCell++;
      }

      return acc;
    }, { total: 0, both: 0, onlyCell: 0, onlyCulto: 0, onlyCult: 0, none: 0, absentCulto: 0, absentCult: 0, absentCell: 0, visitors: 0 });
  }, [members, attendance, isLeaderMode, activeCell, cells, selectedMeetingDate, selectedSundayDate]);

  const loyaltyData = [
    { name: 'Só Célula', value: stats.onlyCell, color: '#f59e0b' },
    { name: 'Só Culto', value: stats.onlyCulto, color: '#a855f7' },
    { name: 'Ambos', value: stats.both, color: '#10b981' },
    { name: 'Inativos', value: stats.none, color: '#ef4444' },
  ];

  const courseStats = React.useMemo(() => {
    const activeMembers = members.filter(m => isLeaderMode && activeCell ? Number(m.cell_id) === Number(activeCell?.id) : true);
    return [
      { name: 'CASAIS COM CRISTO', value: activeMembers.filter(m => m.ecc).length, color: '#3b82f6', short: 'ECC' },
      { name: 'BATISMO', value: activeMembers.filter(m => m.bat).length, color: '#10b981', short: 'BAT' },
      { name: 'INTEGRAÇÃO', value: activeMembers.filter(m => m.integracao).length, color: '#f59e0b', short: 'FCC' },
      { name: 'CONSOLIDAÇÃO', value: activeMembers.filter(m => m.con).length, color: '#ef4444', short: 'CON' },
      { name: 'MATURIDADE', value: activeMembers.filter(m => m.maturidade).length, color: '#a855f7', short: 'TMC' },
      { name: 'DISCIPULADO', value: activeMembers.filter(m => m.ctl).length, color: '#64748b', short: 'MSD' },
      { name: 'POTENCIAL LÍDER', value: activeMembers.filter(m => m.pl).length, color: '#6366f1', short: 'PL' },
      { name: 'VISITANTE', value: activeMembers.filter(m => m.outros).length, color: '#ec4899', short: 'VS' },
    ].sort((a, b) => b.value - a.value);
  }, [members, isLeaderMode, activeCell]);

  const filteredMembers = members.filter(m => {
    const matchesSearch = m.name.toLowerCase().includes(searchTerm.toLowerCase());
    
    let matchesType = true;
    if (memberTypeFilter === 'membros') matchesType = !m.outros;
    else if (memberTypeFilter === 'oficiais') matchesType = m.membro_igreja;
    else if (memberTypeFilter === 'visitantes') matchesType = m.outros;
    else if (memberTypeFilter === 'consolidacao') matchesType = (!m.membro_igreja && !m.outros);

    if (isLeaderMode && activeCell) return Number(m.cell_id) === Number(activeCell?.id) && matchesSearch && matchesType;
    if (filterCellId) return Number(m.cell_id) === Number(filterCellId) && matchesSearch && matchesType;
    return matchesSearch && matchesType;
  });

  const chartData = React.useMemo(() => {
    if (!reports || reports.length === 0) return [];
    
    const processedData = {};
    [...reports].forEach(r => {
      if (!processedData[r.date]) {
        processedData[r.date] = { date: r.date, manha: 0, noite: 0, sabado: 0, geral: 0 };
      }

      const d = new Date(r.date + 'T12:00:00');
      const isSabado = d.getDay() === 6;

      const notesStr = String(r.notes || '');
      const manhaMatch = notesStr.match(/(?:MANH[ÃA]):\s*P:(\d+),\s*V:(\d+),\s*C:(\d+)/i);
      const noiteMatch = notesStr.match(/(?:NOITE):\s*P:(\d+),\s*V:(\d+),\s*C:(\d+)/i);

      const valManha = manhaMatch ? (Number(manhaMatch[1]) + Number(manhaMatch[2]) + Number(manhaMatch[3])) : 0;
      const valNoite = noiteMatch ? (Number(noiteMatch[1]) + Number(noiteMatch[2]) + Number(noiteMatch[3])) : 0;

      if (isSabado) processedData[r.date].sabado += (valManha + valNoite || Number(r.total) || 0);
      else {
        processedData[r.date].manha += valManha;
        processedData[r.date].noite += valNoite;
      }
      processedData[r.date].geral = processedData[r.date].manha + processedData[r.date].noite + processedData[r.date].sabado;
    });

    const sorted = Object.values(processedData).sort((a, b) => a.date.localeCompare(b.date));
    let filtered = sorted;
    const now = new Date();
    if (timeFilter === 'Este Mês') filtered = sorted.filter(r => r.date >= new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split('T')[0]);
    else if (timeFilter === '12m') filtered = sorted.filter(r => r.date >= new Date(now.getFullYear() - 1, now.getMonth(), now.getDate()).toISOString().split('T')[0]);
    else if (timeFilter === '24m') filtered = sorted.filter(r => r.date >= new Date(now.getFullYear() - 2, now.getMonth(), now.getDate()).toISOString().split('T')[0]);

    return filtered.map(r => {
      const d = new Date(r.date + 'T12:00:00');
      return {
        ...r,
        displayDate: d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', ''),
        fullDate: d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' })
      };
    });
  }, [reports, timeFilter]);

  const leaderChartData = React.useMemo(() => {
    if (!attendance || attendance.length === 0) return [];
    
    // 1. Identificar quem são os membros relevantes para este gráfico
    const relevantMembers = isLeaderMode && activeCell 
      ? members.filter(m => Number(m.cell_id) === Number(activeCell?.id) && !m.outros)
      : members.filter(m => !m.outros);
    
    const relevantMemberIds = new Set(relevantMembers.map(m => m.id));
    const expected = relevantMembers.length;

    // 2. Filtrar presenças apenas desses membros
    const filteredAttendance = attendance.filter(a => relevantMemberIds.has(a.member_id));

    const processedData = {};
    filteredAttendance.forEach(a => {
      if (a.status !== 'P') return;
      
      const d = new Date(a.date + 'T12:00:00');
      const isSunday = d.getDay() === 0;
      
      if (!processedData[a.date]) {
        processedData[a.date] = { date: a.date, celula: 0, culto: 0, total: 0 };
      }
      
      if (isSunday) processedData[a.date].culto++;
      else processedData[a.date].celula++;
    });

    // 3. Calcular ausentes com base no esperado daquela célula (ou geral)
    Object.keys(processedData).forEach(date => {
      const d = new Date(date + 'T12:00:00');
      const isSunday = d.getDay() === 0;
      const count = isSunday ? processedData[date].culto : processedData[date].celula;
      
      processedData[date].ausentes = Math.max(0, expected - count);
      processedData[date].total_members = expected;
      processedData[date].total = count;
    });

    const sorted = Object.values(processedData).sort((a, b) => a.date.localeCompare(b.date));
    let filtered = sorted;
    const now = new Date();
    if (timeFilter === 'Este Mês') filtered = sorted.filter(r => r.date >= new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split('T')[0]);
    else if (timeFilter === '12m') filtered = sorted.filter(r => r.date >= new Date(now.getFullYear() - 1, now.getMonth(), now.getDate()).toISOString().split('T')[0]);
    
    return filtered.map(r => {
      const d = new Date(r.date + 'T12:00:00');
      return {
        ...r,
        displayDate: d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', ''),
        fullDate: d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' })
      };
    });
  }, [attendance, timeFilter, activeCell, isLeaderMode, members]);

  const handleEditResumo = (date) => {
    const dbExisting = reports.filter(rep => rep.date === date);
    const existing = dbExisting && dbExisting.length > 0 ? dbExisting.find(rep => currentBranch ? (rep.notes || '').includes(`[${currentBranch}]`) : !(rep.notes || '').match(/\[.*?\]/)) : null;
    let valP = '', valV = '', valK = '';
    if (existing) {
      const manhaMatch = existing.notes?.match(/MANHÃ: P:(\d+), V:(\d+), C:(\d+)/i) || existing.notes?.match(/MANHÃ: P:(\d+), V:(\d+), C:(\d+)/);
      if (manhaMatch) { valP = manhaMatch[1]; valV = manhaMatch[2]; valK = manhaMatch[3]; }
    }
    setQuickEntryForm({
      date: date,
      type: 'manha',
      total: valP,
      visitors: valV,
      kids: valK,
      notes: existing ? (existing.notes || '').split('] ').pop()?.replace(`[${currentBranch}] `, '') || '' : ''
    });
    setShowQuickEntry(true);
  };

  const saveQuickEntry = async () => {
    if (!quickEntryForm.total) return alert('Informe o total de pessoas.');

    const date = quickEntryForm.date;
    // Buscar do banco para garantir que não temos duplicados por race condition
    const { data: dbExisting } = await supabase.from('reports').select('*').eq('date', date);
    const existing = dbExisting && dbExisting.length > 0 ? dbExisting.find(r => currentBranch ? (r.notes || '').includes(`[${currentBranch}]`) : !(r.notes || '').match(/\[.*?\]/)) : null;
    
    // Preparar dados com base no tipo
    const valP = Number(quickEntryForm.total);
    const valV = Number(quickEntryForm.visitors || 0);
    const valK = Number(quickEntryForm.kids || 0);

    let payload = {};
    let notes = '';

    if (existing) {
      // Se já existe, vamos atualizar apenas a parte correspondente
      // Tentamos extrair os valores atuais das notas ou colunas
      const manhaMatch = existing.notes?.match(/MANHÃ: P:(\d+), V:(\d+), C:(\d+)/);
      const noiteMatch = existing.notes?.match(/NOITE: P:(\d+), V:(\d+), C:(\d+)/);

      let pM = manhaMatch ? Number(manhaMatch[1]) : 0;
      let vM = manhaMatch ? Number(manhaMatch[2]) : 0;
      let kM = manhaMatch ? Number(manhaMatch[3]) : 0;
      let pN = noiteMatch ? Number(noiteMatch[1]) : 0;
      let vN = noiteMatch ? Number(noiteMatch[2]) : 0;
      let kN = noiteMatch ? Number(noiteMatch[3]) : 0;

      if (quickEntryForm.type === 'manha') { pM = valP; vM = valV; kM = valK; }
      else if (quickEntryForm.type === 'noite') { pN = valP; vN = valV; kN = valK; }
      else if (quickEntryForm.type === 'sabado') { pM = valP; vM = valV; kM = valK; pN = 0; vN = 0; kN = 0; }

      const totalMembers = pM + pN;
      const totalVisitors = vM + vN;
      const totalKids = kM + kN;
      const grandTotal = totalMembers + totalVisitors + totalKids;
      
      const customNote = quickEntryForm.notes && quickEntryForm.notes.trim() !== '' ? quickEntryForm.notes.trim() : (existing.notes?.split('] ').pop()?.replace(`[${currentBranch}] `, '') || '');
      notes = `[MANHÃ: P:${pM}, V:${vM}, C:${kM}] [NOITE: P:${pN}, V:${vN}, C:${kN}] ${customNote}`;
      if (currentBranch) notes = `[${currentBranch}] ${notes}`;

      payload = {
        members: totalMembers,
        visitors: totalVisitors,
        frequenters: totalKids,
        total: grandTotal,
        notes: notes
      };

      const { error } = await supabase.from('reports').update(payload).eq('id', existing.id);
      if (error) throw error;
    } else {
      // Novo registro
      let pM = 0, vM = 0, kM = 0, pN = 0, vN = 0, kN = 0;
      if (quickEntryForm.type === 'manha' || quickEntryForm.type === 'sabado') { pM = valP; vM = valV; kM = valK; }
      else { pN = valP; vN = valV; kN = valK; }

      const totalMembers = pM + pN;
      const totalVisitors = vM + vN;
      const totalKids = kM + kN;
      const grandTotal = totalMembers + totalVisitors + totalKids;
      const customNote = quickEntryForm.notes ? quickEntryForm.notes.trim() : '';
      notes = `[MANHÃ: P:${pM}, V:${vM}, C:${kM}] [NOITE: P:${pN}, V:${vN}, C:${kN}] ${customNote}`;
      if (currentBranch) notes = `[${currentBranch}] ${notes}`;

      payload = {
        date,
        members: totalMembers,
        visitors: totalVisitors,
        frequenters: totalKids,
        total: grandTotal,
        notes: notes
      };

      const { error } = await supabase.from('reports').insert(payload);
      if (error) throw error;
      
      // Atualizar estado local
      const { data: inserted } = await supabase.from('reports').select('*').eq('date', date).order('created_at', { ascending: false }).limit(1);
      if (inserted) setReports(prev => [inserted[0], ...prev]);
    }

    await fetchReports();
    setShowQuickEntry(false);
    setQuickEntryForm({
      date: getLocalDate(),
      type: 'manha',
      total: '',
      visitors: '0',
      kids: '0',
      notes: ''
    });
    alert('Contagem salva com sucesso!');
  };

  const openReportForm = () => {
    const targetMembers = (isLeaderMode && activeCell) 
      ? members.filter(m => Number(m.cell_id) === Number(activeCell?.id))
      : members;
    
    const churchStats = targetMembers.reduce((acc, m) => {
      const { isPresentCell, isPresentCult } = getMemberEngagement(m);
      const attended = isLeaderMode ? isPresentCell : isPresentCult;
      
      if (attended) acc.people++;
      if (m.outros && attended) acc.visitors++;
      return acc;
    }, { people: 0, visitors: 0 });
    
    setReportForm({
      ...reportForm,
      date: new Date().toISOString().split('T')[0],
      night_people: churchStats.people,
      night_visitors: churchStats.visitors,
      night_kids: 0,
      morning_people: 0,
      morning_visitors: 0,
      morning_kids: 0
    });
    setShowReportForm(true);
  };

  // Verificação de "Segurança Máxima" para garantir que o celular detecte o link
  const getRawCellId = () => {
    if (typeof window === 'undefined') return null;
    const url = window.location.href;
    const search = window.location.search;
    const params = new URLSearchParams(search);
    
    if (params.has('cellId')) return params.get('cellId');
    if (url.includes('cellId=')) {
      const match = url.match(/cellId=(\d+)/);
      return match ? match[1] : null;
    }
    return null;
  };

  const currentCellId = cellIdParam || getRawCellId();
  const hasCellParam = !!currentCellId;

  const t = {
    bg: darkMode ? 'bg-[#020617]' : 'bg-[#f8fafc]',
    card: darkMode ? 'bg-[#0f172a]/40 border-white/5' : 'bg-white border-slate-200 shadow-sm',
    sidebar: darkMode ? 'bg-[#0f172a]' : 'bg-white shadow-xl',
    text: darkMode ? 'text-white' : 'text-slate-900',
    subText: darkMode ? 'text-slate-500' : 'text-slate-400',
    border: darkMode ? 'border-white/5' : 'border-slate-100',
    hover: darkMode ? 'hover:bg-white/5' : 'hover:bg-slate-50',
    tableHead: darkMode ? 'bg-white/5' : 'bg-slate-50',
  };

  if (authLoading || !isInitialized) return (
    <div className="min-h-screen bg-[#020617] flex items-center justify-center text-white italic font-bold text-xl animate-pulse">
      IBM-UP...
    </div>
  );
  
  if (!session && !leaderCell && !activeSector) {
    return (
      <>
        <div className="min-h-screen bg-[#020617] flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-md space-y-6 animate-in fade-in duration-500 my-auto">
            <div className="text-center">
              <div className="w-20 h-20 bg-blue-600 rounded-3xl mx-auto flex items-center justify-center text-white shadow-2xl shadow-blue-600/20 mb-6 rotate-3 hover:rotate-0 transition-all duration-500">
                <Users size={40} />
              </div>
              <h1 className="text-5xl font-black italic uppercase tracking-tighter text-white">IBM-UP</h1>
              <p className="text-blue-500 font-black uppercase text-[10px] tracking-[0.3em] mt-2">Acesso Restrito</p>
            </div>
            <form onSubmit={handleLogin} className="space-y-4 bg-white/5 p-8 rounded-3xl border border-white/10 backdrop-blur-md">
              <InputCompact label="E-MAIL" value={authForm.email} onChange={val => setAuthForm({ ...authForm, email: val })} dark={true} type="email" autoCapitalize="off" />
              <InputCompact label="SENHA" value={authForm.password} onChange={val => setAuthForm({ ...authForm, password: val })} dark={true} type="password" autoCapitalize="off" />
              <button type="submit" className="w-full bg-blue-600 hover:bg-blue-500 text-white py-5 rounded-2xl font-black text-sm uppercase tracking-widest transition-all shadow-xl shadow-blue-900/20 active:scale-95">Entrar no Painel</button>
              
              <button 
                type="button" 
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  // Se tem cellId na URL, usar essa célula diretamente
                  if (hasCellParam) {
                    const cell = activeCell || cells.find(c => String(c.id) === String(currentCellId));
                    if (cell) {
                      setSelectedCellForConfig(cell);
                      setActiveCell(cell);
                    }
                  } else {
                    setSelectedCellForConfig(null);
                  }
                  setLeaderConfigForm({ email: '', password: '' });
                  setShowLeaderConfig(true);
                }}
                className="w-full mt-4 border border-emerald-600/30 text-emerald-500 py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest hover:bg-emerald-600/10 transition-all flex flex-col items-center gap-1"
              >
                <span className="opacity-50 text-[7px]">Líder de Célula / Setor</span>
                PRIMEIRO ACESSO? CADASTRE SUA SENHA
              </button>

              <div className="text-center pt-2">
                <button 
                  type="button"
                  onClick={() => setIsRecoveringPassword(true)}
                  className="text-[10px] font-black uppercase text-slate-500 hover:text-blue-500 transition-all tracking-widest"
                >
                  Esqueci minha senha
                </button>
              </div>
            </form>
          </div>
        </div>

        {isRecoveringPassword && (
          <div className="fixed inset-0 bg-slate-950/90 backdrop-blur-md z-[9999] flex items-center justify-center p-4">
            <form onSubmit={handleForgotPassword} className={`${darkMode ? 'bg-[#0f172a]' : 'bg-white'} w-full max-w-md rounded-3xl p-8 border ${t.border} shadow-2xl relative text-left`}>
              <button type="button" onClick={() => setIsRecoveringPassword(false)} className="absolute top-4 right-4 p-2 text-slate-500 hover:text-white rounded-full transition-all"><X size={24} /></button>
              <h2 className="text-3xl font-black mb-4 italic uppercase tracking-tighter text-blue-500">Recuperar Senha</h2>
              <p className="text-[10px] text-slate-500 font-bold uppercase mb-6 leading-relaxed">Enviaremos um link de redefinição para o seu e-mail cadastrado.</p>
              <InputCompact label="SEU E-MAIL CADASTRADO" value={recoveryEmail} onChange={val => setRecoveryEmail(val)} dark={darkMode} type="email" autoCapitalize="off" />
              <button type="submit" className="w-full bg-blue-600 hover:bg-blue-500 text-white py-4 rounded-xl font-black text-xs uppercase mt-6 transition-all">Enviar E-mail de Recuperação</button>
            </form>
          </div>
        )}

        {showResetForm && (
          <div className="fixed inset-0 bg-slate-950/90 backdrop-blur-md z-[9999] flex items-center justify-center p-4">
            <form onSubmit={handleChangePassword} className={`${darkMode ? 'bg-[#0f172a]' : 'bg-white'} w-full max-w-md rounded-3xl p-8 border ${t.border} shadow-2xl relative text-left`}>
              <h2 className="text-3xl font-black mb-4 italic uppercase tracking-tighter text-blue-500">Nova Senha</h2>
              <p className="text-[10px] text-slate-500 font-bold uppercase mb-6 leading-relaxed">Digite sua nova senha abaixo para recuperar o acesso.</p>
              <InputCompact label="NOVA SENHA" value={authForm.newPassword} onChange={val => setAuthForm({ ...authForm, newPassword: val })} dark={darkMode} type="password" autoCapitalize="off" />
              <button type="submit" className="w-full bg-emerald-600 hover:bg-emerald-500 text-white py-4 rounded-xl font-black text-xs uppercase mt-6 transition-all">Definir Nova Senha</button>
            </form>
          </div>
        )}

        {showLeaderConfig && (
          <div className="fixed inset-0 bg-slate-950/90 backdrop-blur-md z-[9999] flex items-center justify-center p-4 overflow-y-auto">
            <form onSubmit={saveLeaderConfig} className={`${darkMode ? 'bg-[#0f172a]' : 'bg-white'} w-full max-w-md rounded-3xl border ${t.border} shadow-2xl flex flex-col relative text-left my-auto`}>
              <div className="p-6 border-b border-white/5 flex justify-between items-center">
                <h2 className="text-xl font-black italic uppercase tracking-tighter text-emerald-500">
                  {searchParams.get('role') === 'trainee' ? 'Acesso Treinamento' : 'Primeiro Acesso'}
                </h2>
                <button type="button" onClick={() => { setShowLeaderConfig(false); setSelectedCellForConfig(null); }} className="p-2 text-slate-500 hover:text-white rounded-full transition-all"><X size={20}/></button>
              </div>
              <div className="p-6 space-y-4">
                <p className="text-[10px] text-slate-500 font-bold uppercase leading-relaxed">
                  {searchParams.get('role') === 'trainee' 
                    ? 'Defina seus dados como Líder em Treinamento para acessar o painel desta célula.' 
                    : 'Selecione sua célula e defina o e-mail e senha que você usará para acessar o painel.'}
                </p>
                
                {!activeCell && (
                  <div>
                    <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-2">Selecione sua Célula ou Setor</label>
                    <select
                      value={selectedCellForConfig ? (selectedCellForConfig.isSector ? `sector-${selectedCellForConfig.id}` : selectedCellForConfig.id) : ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) {
                          setSelectedCellForConfig(null);
                          return;
                        }
                        if (val.startsWith('sector-')) {
                          const sId = val.replace('sector-', '');
                          const sector = sectors.find(s => String(s.id) === sId);
                          setSelectedCellForConfig(sector ? { ...sector, isSector: true } : null);
                        } else {
                          const cell = cells.find(c => String(c.id) === val);
                          setSelectedCellForConfig(cell || null);
                        }
                      }}
                      className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white font-bold text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/50 appearance-none"
                      required
                    >
                      <option value="" className="bg-slate-900">-- Escolha sua célula ou setor --</option>
                      {(() => {
                        // Agrupar células por setor
                        const grouped = {};
                        cells.forEach(c => {
                          const sectorName = sectors.find(s => s.id === c.sector_id)?.name || 'Sem Setor';
                          if (!grouped[sectorName]) grouped[sectorName] = { sector: sectors.find(s => s.id === c.sector_id), cells: [] };
                          grouped[sectorName].cells.push(c);
                        });
                        return Object.entries(grouped).map(([sectorName, data]) => (
                          <optgroup key={sectorName} label={sectorName}>
                            {data.sector && (
                              <option value={`sector-${data.sector.id}`} className="bg-slate-800 text-blue-400 font-black">
                                ✨ LÍDER DO SETOR: {data.sector.name} {data.sector.login_email ? '✓' : ''}
                              </option>
                            )}
                            {data.cells.sort((a, b) => a.name.localeCompare(b.name)).map(c => (
                              <option key={c.id} value={c.id} className="bg-slate-900">
                                {c.name} {c.login_email ? '✓' : ''}
                              </option>
                            ))}
                          </optgroup>
                        ));
                      })()}
                    </select>
                    {selectedCellForConfig?.login_email && (
                      <p className="text-[9px] text-amber-400 font-bold uppercase mt-2 flex items-center gap-1">
                        âš  Esta célula já tem acesso configurado. Ao salvar, as credenciais serão substituídas.
                      </p>
                    )}
                  </div>
                )}
                {activeCell && (
                  <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-3">
                    <p className="text-[10px] text-emerald-400 font-black uppercase">Célula: {activeCell.name}</p>
                  </div>
                )}

                {searchParams.get('role') === 'trainee' && (
                  <InputCompact label="SEU NOME COMPLETO" value={leaderConfigForm.name || ''} onChange={val => setLeaderConfigForm({...leaderConfigForm, name: val})} dark={darkMode} />
                )}
                <InputCompact label="E-MAIL DE ACESSO" value={leaderConfigForm.email} onChange={val => setLeaderConfigForm({...leaderConfigForm, email: val})} dark={darkMode} type="email" autoCapitalize="off" />
                <InputCompact label="SENHA DE ACESSO" value={leaderConfigForm.password} onChange={val => setLeaderConfigForm({...leaderConfigForm, password: val})} dark={darkMode} type="password" autoCapitalize="off" />
              </div>
              <div className="p-6 border-t border-white/5 flex gap-3">
                <button type="button" onClick={() => { setShowLeaderConfig(false); setSelectedCellForConfig(null); }} className="flex-1 py-3 text-slate-500 font-black uppercase text-[10px] hover:bg-white/5 rounded-xl transition-all">Cancelar</button>
                <button type="submit" className="flex-[2] bg-emerald-600 hover:bg-emerald-500 text-white py-3 rounded-xl font-black text-xs uppercase shadow-lg shadow-emerald-600/20 transition-all">Salvar Acesso</button>
              </div>
            </form>
          </div>
        )}
      </>
    );
  }


  if (loading) return (
    <div className={`flex flex-col h-screen ${t.bg} items-center justify-center`}>
      <Loader2 className="text-blue-500 animate-spin mb-4" size={48} />
      <p className="font-black italic uppercase tracking-widest text-xs opacity-50">Sincronizando com a nuvem...</p>
    </div>
  );

  const closeMobileSidebar = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setSidebarOpen(false);
    }
  };

  const navigateTab = (tab) => {
    setActiveTab(tab);
    closeMobileSidebar();
  };

  const exitLeaderMode = () => {
    setIsLeaderMode(false);
    setActiveCell(null);
    setActiveTab('dashboard');
    closeMobileSidebar();
  };

  return (
    <div className={`flex h-screen ${t.bg} ${t.text} transition-all duration-300 font-sans overflow-hidden relative`}>
      {/* Overlay para mobile quando sidebar aberta */}
      {sidebarOpen && (
        <div 
          className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-[45] md:hidden transition-opacity"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      
      <aside className={`
        fixed top-0 left-0 inset-y-0 md:relative h-full z-50 transition-all duration-300 ease-in-out border-r ${t.border} ${t.sidebar} flex flex-col overflow-hidden
        ${sidebarOpen ? 'w-64 translate-x-0' : 'w-0 -translate-x-full md:w-20 md:translate-x-0'}
      `}>
        <div className="p-6 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center text-white shadow-lg shrink-0"><Users size={18} /></div>
            {sidebarOpen && <span className={`font-black text-lg tracking-tighter ${t.text} italic truncate`}>IBM-<span className="text-blue-500 uppercase">UP</span></span>}
          </div>
          {sidebarOpen && (
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="md:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-all"
              aria-label="Fechar menu"
            >
              <X size={18} />
            </button>
          )}
        </div>
        <nav className="flex-1 px-3 space-y-1 overflow-y-auto">
          {isLeaderMode ? (
            <>
              <MenuBtn icon={<LayoutDashboard size={18} />} label="Dashboard" active={activeTab === 'leader-dashboard'} onClick={() => navigateTab('leader-dashboard')} open={sidebarOpen} dark={darkMode} />
              <MenuBtn icon={<ClipboardList size={18} />} label="Frequência Célula" active={activeTab === 'leader-attendance'} onClick={() => navigateTab('leader-attendance')} open={sidebarOpen} dark={darkMode} />
              <MenuBtn icon={<Users size={18} />} label="Membros" active={activeTab === 'leader-members'} onClick={() => navigateTab('leader-members')} open={sidebarOpen} dark={darkMode} />
              <MenuBtn icon={<Sun size={18} />} label="Cultos" active={activeTab === 'leader-culto'} onClick={() => navigateTab('leader-culto')} open={sidebarOpen} dark={darkMode} />
               <div className="pt-4 mt-4 border-t border-white/5 space-y-1">
                 <p className="text-[7px] font-black text-slate-500 uppercase px-3 mb-2 tracking-widest">Equipe da Célula</p>
                 <MenuBtn 
                   icon={<Plus size={18} />} 
                   label="Convidar Treinee" 
                   onClick={() => {
                     const link = `${window.location.origin}${window.location.pathname}?${currentBranch ? 'branch=' + currentBranch.toLowerCase() + '&' : ''}cellId=${activeCell?.id}&role=trainee`;
                     safeCopyToClipboard(link);
                     closeMobileSidebar();
                     alert('Link de convite para Líder em Treinamento copiado!\nEnvie para o seu auxiliar.');
                   }} 
                   open={sidebarOpen} 
                   dark={darkMode} 
                 />
                 <MenuBtn 
                   icon={<ShieldCheck size={18} />} 
                   label="Configurar Acesso" 
                   onClick={() => {
                     setLeaderConfigForm({ 
                       email: leaderCell?.isTraineeLogin ? leaderCell?.trainee_login_email : (leaderCell?.login_email || activeCell?.login_email || ''), 
                       password: leaderCell?.isTraineeLogin ? leaderCell?.trainee_login_password : (leaderCell?.login_password || activeCell?.login_password || ''),
                       name: leaderCell?.isTraineeLogin ? leaderCell?.trainee_leader_name : ''
                     });
                     setShowLeaderConfig(true);
                     closeMobileSidebar();
                   }} 
                   open={sidebarOpen} 
                   dark={darkMode} 
                 />
               </div>
            </>
          ) : (
            <>
              <MenuBtn icon={<LayoutDashboard size={18} />} label="Dashboard" active={activeTab === 'dashboard'} onClick={() => navigateTab('dashboard')} open={sidebarOpen} dark={darkMode} />
              <MenuBtn icon={<ClipboardList size={18} />} label="Relatórios" active={activeTab === 'reports'} onClick={() => navigateTab('reports')} open={sidebarOpen} dark={darkMode} />
              <MenuBtn icon={<Users size={18} />} label="Membros" active={activeTab === 'members'} onClick={() => { setFilterCellId(null); setSearchTerm(''); navigateTab('members'); }} open={sidebarOpen} dark={darkMode} />
              <MenuBtn icon={<Home size={18} />} label="Células" active={activeTab === 'cells'} onClick={() => navigateTab('cells')} open={sidebarOpen} dark={darkMode} />
              <MenuBtn icon={<Sun size={18} />} label="Cultos" active={activeTab === 'cultos' || activeTab === 'leader-culto'} onClick={() => navigateTab(isLeaderMode ? 'leader-culto' : 'cultos')} open={sidebarOpen} dark={darkMode} />
              <MenuBtn icon={<Map size={18} />} label="Setores" active={activeTab === 'sectors'} onClick={() => navigateTab('sectors')} open={sidebarOpen} dark={darkMode} />
              <MenuBtn icon={<ClipboardList size={18} />} label="Relatório Pastoral" active={activeTab === 'pastoral-report'} onClick={() => navigateTab('pastoral-report')} open={sidebarOpen} dark={darkMode} />
              <MenuBtn icon={<Activity size={18} />} label="Relatório Presença" active={activeTab === 'attendance-report'} onClick={() => navigateTab('attendance-report')} open={sidebarOpen} dark={darkMode} />
              
              <div className="pt-4 mt-4 border-t border-white/5 space-y-1">
                <p className="text-[7px] font-black text-slate-500 uppercase px-3 mb-2 tracking-widest">Filtros Globais</p>
                {currentBranch ? (
                  !isBranchPastor && (
                    <MenuBtn 
                      icon={<MapPin size={18} className="text-amber-500" />} 
                      label="Voltar p/ Sede" 
                      active={false} 
                      onClick={() => window.location.href = window.location.origin} 
                      open={sidebarOpen} 
                      dark={darkMode} 
                    />
                  )
                ) : (
                  !isBranchPastor && branchConfigs.map(b => (
                    <MenuBtn 
                      key={b.id}
                      icon={<MapPin size={18} className="text-blue-500" />} 
                      label={`Visão ${b.name}`} 
                      active={false} 
                      onClick={() => window.location.href = window.location.origin + '?branch=' + b.name.toLowerCase()} 
                      open={sidebarOpen} 
                      dark={darkMode} 
                    />
                  ))
                )}
                {!isBranchPastor && !isLeaderMode && (
                  <div className="pt-2">
                    <MenuBtn icon={<Edit2 size={18} />} label="Configurar Filiais" active={activeTab === 'branch-configs'} onClick={() => navigateTab('branch-configs')} open={sidebarOpen} dark={darkMode} />
                  </div>
                )}
              </div>
            </>
          )}
        </nav>
        <div className={`p-4 border-t ${t.border} space-y-2 shrink-0`}>
           <button 
             type="button"
             onClick={() => setDarkMode(!darkMode)} 
             className={`w-full flex items-center gap-3 p-3 text-[10px] ${darkMode ? 'text-amber-400 hover:bg-amber-400/10' : 'text-slate-500 hover:bg-slate-500/10'} rounded-xl transition-all font-black uppercase tracking-widest mb-1`}
           >
             {darkMode ? <Sun size={16}/> : <Moon size={16}/>}
             {sidebarOpen && (darkMode ? 'Modo Claro' : 'Modo Escuro')}
           </button>

           {isLeaderMode && (session || isSectorMode) && (
             <button type="button" onClick={exitLeaderMode} className="w-full flex items-center gap-3 p-3 text-[10px] text-blue-500 hover:bg-blue-500/10 rounded-xl transition-all font-black uppercase tracking-widest mb-1"><LayoutDashboard size={16}/> {sidebarOpen && 'Painel Geral'}</button>
           )}

           <button type="button" onClick={handleLogout} className="w-full flex items-center gap-3 p-3 text-[10px] text-red-500/70 hover:text-red-500 hover:bg-red-400/5 rounded-xl transition-all font-black uppercase tracking-widest"><Power size={16}/> {sidebarOpen && 'Encerrar Sessão'}</button>
           {sidebarOpen && (
              <div className="pt-2 px-3">
                <p className="text-[7px] font-bold text-slate-600 uppercase tracking-widest text-center">IBM-UP v2026.05.11.0317</p>
              </div>
            )}
        </div>
      </aside>

      <main className="flex-1 overflow-auto flex flex-col relative">
        <header className={`sticky top-0 z-40 ${t.bg}/80 backdrop-blur-md border-b ${t.border} px-4 sm:px-6 py-3 flex justify-between items-center shrink-0`}>
          <div className="flex items-center gap-2 sm:gap-4 min-w-0">
            <button type="button" onClick={(e) => { e.stopPropagation(); setSidebarOpen(!sidebarOpen); }} className={`p-2 border rounded-lg ${t.subText} hover:text-white transition-all shrink-0`} aria-label="Abrir menu"><Menu size={18} /></button>
            <div className="hidden sm:block">
              <h1 className={`text-base font-black ${t.text} italic uppercase tracking-tighter`}>IBM-UP</h1>
              <div className="flex items-center gap-2">
                <p className={`${t.subText} text-[8px] font-bold uppercase tracking-widest whitespace-nowrap`}>
                  {isLeaderMode ? (leaderCell?.isTraineeLogin ? `Treinamento: ${activeCell?.name || ''}` : `Líder: ${activeCell?.name || ''}`) : (isSectorMode ? `Líder do Setor: ${activeSector?.name || ''}` : 'Gestão Estratégica')}
                </p>
                {isLeaderMode && (session || isSectorMode) && (
                  <button 
                    type="button"
                    onClick={exitLeaderMode} 
                    className="flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white px-3 py-1.5 rounded-full font-black text-[8px] uppercase italic tracking-tighter transition-all shadow-lg shadow-blue-600/40"
                  >
                    <ArrowLeft size={12} />
                    VOLTAR
                  </button>
                )}
              </div>
            </div>
            {/* Título Mobile */}
            <div className="sm:hidden min-w-0">
              <h1 className={`text-sm font-black ${t.text} italic uppercase tracking-tighter truncate`}>
                {isLeaderMode && activeCell ? activeCell.name : 'IBM-UP'}
              </h1>
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2">
            <button type="button" onClick={() => setShowVisitorModal(true)} className="bg-blue-600 hover:bg-blue-500 text-white p-2 sm:px-4 sm:py-2 rounded-xl font-black text-[10px] uppercase italic tracking-widest flex items-center gap-2 transition-all shadow-lg shadow-blue-600/20">
              <Users size={14}/> <span className="hidden xs:inline">+ VISITANTE</span>
            </button>
            <div className="flex items-center gap-1.5 bg-emerald-500/10 px-3 py-1.5 rounded-full border border-emerald-500/20 mr-2">
              <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse" />
              <span className="text-[8px] font-black uppercase text-emerald-500 tracking-widest">Cloud Sync</span>
            </div>
            {pendingAttendance.length > 0 && (
              <button 
                type="button"
                onClick={saveHistoryAttendance}
                disabled={isSavingAttendance}
                className="bg-red-600 hover:bg-red-500 text-white px-4 py-2 rounded-xl font-black text-[10px] uppercase italic tracking-widest flex items-center gap-2 transition-all shadow-lg shadow-red-600/40 animate-bounce"
              >
                {isSavingAttendance ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14}/>}
                SALVAR {pendingAttendance.length}
              </button>
            )}
            <button type="button" onClick={() => setDarkMode(!darkMode)} className={`p-2 ${darkMode ? 'text-amber-400' : 'text-slate-500'} hover:scale-110 transition-all rounded-lg ml-2`} title={darkMode ? "Ativar Modo Claro" : "Ativar Modo Escuro"}>
              {darkMode ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <button type="button" onClick={() => setIsChangingPassword(true)} className={`p-2 ${darkMode ? 'text-slate-500 hover:text-blue-500' : 'text-slate-400 hover:text-blue-600'} transition-all rounded-lg ml-2`} title="Mudar Senha">
              <ShieldCheck size={18} />
            </button>
          </div>
        </header>

        {/* Barra de navegação rápida dentro da célula (garante acesso em 1 toque para Presença/Falta no celular) */}
        {isLeaderMode && activeCell && (
          <div className={`border-b ${t.border} ${t.sidebar} px-4 sm:px-6 py-2.5 flex items-center gap-2 overflow-x-auto shrink-0`}>
            <button
              type="button"
              onClick={() => navigateTab('leader-attendance')}
              className={`px-3.5 py-2 rounded-xl font-black text-[10px] uppercase tracking-wider whitespace-nowrap flex items-center gap-1.5 transition-all shrink-0 ${activeTab === 'leader-attendance' ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-600/20' : 'bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20'}`}
            >
              <ClipboardList size={14} /> Presença / Falta
            </button>
            <button
              type="button"
              onClick={() => navigateTab('leader-members')}
              className={`px-3.5 py-2 rounded-xl font-black text-[10px] uppercase tracking-wider whitespace-nowrap flex items-center gap-1.5 transition-all shrink-0 ${activeTab === 'leader-members' ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/20' : 'bg-white/5 text-slate-400 hover:text-white'}`}
            >
              <Users size={14} /> Membros
            </button>
            <button
              type="button"
              onClick={() => navigateTab('leader-dashboard')}
              className={`px-3.5 py-2 rounded-xl font-black text-[10px] uppercase tracking-wider whitespace-nowrap flex items-center gap-1.5 transition-all shrink-0 ${activeTab === 'leader-dashboard' ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/20' : 'bg-white/5 text-slate-400 hover:text-white'}`}
            >
              <LayoutDashboard size={14} /> Dashboard
            </button>
            <button
              type="button"
              onClick={() => navigateTab('leader-culto')}
              className={`px-3.5 py-2 rounded-xl font-black text-[10px] uppercase tracking-wider whitespace-nowrap flex items-center gap-1.5 transition-all shrink-0 ${activeTab === 'leader-culto' ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/20' : 'bg-white/5 text-slate-400 hover:text-white'}`}
            >
              <Sun size={14} /> Cultos
            </button>
            {(session || isSectorMode) && (
              <button
                type="button"
                onClick={exitLeaderMode}
                className="sm:hidden ml-auto px-3 py-2 rounded-xl font-black text-[10px] uppercase tracking-wider whitespace-nowrap flex items-center gap-1 bg-slate-800 text-slate-300 shrink-0"
              >
                <ArrowLeft size={12} /> Voltar
              </button>
            )}
          </div>
        )}

        <div className="p-4 sm:p-6 md:p-10 space-y-6 md:space-y-10 animate-in fade-in duration-500 max-w-[1600px] mx-auto w-full">
          {activeTab === 'branch-configs' && !isBranchPastor && (
            <div className="space-y-8">
              <header className="flex justify-between items-center">
                <div>
                  <h2 className="text-3xl font-black italic uppercase tracking-tighter">Filiais</h2>
                  <p className="text-[10px] text-blue-500 font-black uppercase tracking-widest mt-1">Configuração de Pastores e Acessos</p>
                </div>
                <button 
                  onClick={() => setShowBranchForm(true)}
                  className="bg-blue-600 hover:bg-blue-500 text-white px-6 py-3 rounded-2xl font-black text-xs uppercase italic tracking-widest shadow-xl shadow-blue-600/20 transition-all flex items-center gap-2"
                >
                  <Plus size={16} /> NOVA FILIAL
                </button>
              </header>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {branchConfigs.map(branch => (
                  <div key={branch.id} className={`${t.card} p-6 rounded-3xl relative group`}>
                    <button onClick={() => deleteItem('branch_configs', branch.id)} className="absolute top-4 right-4 p-2 text-red-500/50 hover:text-red-500 hover:bg-red-500/10 rounded-full transition-all opacity-0 group-hover:opacity-100">
                      <Trash2 size={16} />
                    </button>
                    <div className="w-12 h-12 bg-blue-500/10 rounded-2xl flex items-center justify-center text-blue-500 mb-4">
                      <MapPin size={24} />
                    </div>
                    <h3 className="text-xl font-black uppercase tracking-tighter mb-1">{branch.name}</h3>
                    <p className="text-xs text-slate-500 font-bold break-all">{branch.pastor_email}</p>
                    <div className="mt-4 pt-4 border-t border-white/5">
                      <p className="text-[10px] text-emerald-500 font-black uppercase tracking-widest">
                        PREFIXO: [{branch.name}]
                      </p>
                    </div>
                  </div>
                ))}
                {branchConfigs.length === 0 && (
                  <div className="col-span-full py-12 text-center border-2 border-dashed border-white/10 rounded-3xl">
                    <MapPin size={48} className="mx-auto text-slate-500 mb-4 opacity-50" />
                    <p className="text-lg font-black uppercase tracking-widest text-slate-400">Nenhuma Filial Cadastrada</p>
                    <p className="text-xs font-bold text-slate-500 mt-2 max-w-md mx-auto">Cadastre filiais para fornecer um painel isolado para os pastores e usar o prefixo dinâmico no banco de dados.</p>
                  </div>
                )}
              </div>
            </div>
          )}

          {(activeTab === 'cultos' || activeTab === 'leader-culto') && (
            <div className="space-y-8">
              <header className="flex justify-between items-center">
                <div>
                  <h2 className="text-3xl font-black italic uppercase tracking-tighter">{isLeaderMode ? 'Frequência da Célula no Culto' : 'Gestão de Cultos'}</h2>
                  <p className="text-[10px] text-blue-500 font-black uppercase tracking-widest mt-1">
                    {isLeaderMode ? `Análise de presença dos membros da célula ${activeCell?.name}` : 'Lançamento Rápido e Análise de Frequência'}
                  </p>
                </div>
                {!isLeaderMode && (
                  <button 
                    onClick={() => setShowQuickEntry(true)} 
                    className="bg-blue-600 hover:bg-blue-500 text-white px-8 py-4 rounded-2xl font-black text-xs uppercase italic tracking-widest shadow-xl shadow-blue-600/20 transition-all hover:scale-105 active:scale-95 flex items-center gap-3"
                  >
                    <Activity size={18} /> LANÇAMENTO RÁPIDO
                  </button>
                )}
              </header>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                <div className={`${t.card} lg:col-span-12 border rounded-3xl p-8`}>
                  <div className="flex justify-between items-center mb-10">
                    <h3 className="text-[12px] font-black uppercase tracking-widest flex items-center gap-2 text-slate-500">
                      <LineIcon size={16} /> {isLeaderMode ? 'Evolução de Presença (Membros)' : 'Evolução Detalhada por Culto'}
                    </h3>
                    <div className="flex bg-white/5 p-1.5 rounded-2xl border border-white/5">
                      {['Este Mês', '12m', '24m', 'Tudo'].map(f => (
                        <button key={f} onClick={() => setTimeFilter(f)} className={`px-4 py-2 rounded-xl text-[9px] font-black uppercase tracking-widest transition-all ${timeFilter === f ? 'bg-blue-600 text-white shadow-lg' : 'text-slate-500 hover:text-white'}`}>{f}</button>
                      ))}
                    </div>
                  </div>
                  
                  <div className="h-[400px] w-full">
                    {!isLeaderMode && (
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={chartData}>
                          <defs>
                            <linearGradient id="colorTotal" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
                              <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                            </linearGradient>
                            <linearGradient id="colorManha" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#fbbf24" stopOpacity={0.2} />
                              <stop offset="95%" stopColor="#fbbf24" stopOpacity={0} />
                            </linearGradient>
                            <linearGradient id="colorNoite" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.2} />
                              <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0} />
                            </linearGradient>
                            <linearGradient id="colorSabado" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#10b981" stopOpacity={0.2} />
                              <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="#ffffff05" vertical={false} />
                          <XAxis dataKey="displayDate" stroke="#475569" fontSize={9} axisLine={false} tickLine={false} dy={10} interval={Math.ceil(chartData.length / 15)} />
                          <YAxis stroke="#475569" fontSize={9} axisLine={false} tickLine={false} width={30} domain={[0, 'auto']} />
                          <Tooltip content={<CustomTooltip dark={darkMode} />} />
                          <Legend verticalAlign="top" height={36} content={({ payload }) => (
                            <div className="flex justify-center gap-6 mb-8">
                              {payload.map((entry, index) => (
                                <div key={index} className="flex items-center gap-2">
                                  <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: entry.color }} />
                                  <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">{entry.value}</span>
                                </div>
                              ))}
                            </div>
                          )} />
                          <Area name="Manhã" type="linear" dataKey="manha" stroke="#fbbf24" strokeWidth={3} fill="url(#colorManha)" fillOpacity={0.1} dot={{ r: 4, fill: '#fbbf24' }} />
                          <Area name="Noite" type="linear" dataKey="noite" stroke="#8b5cf6" strokeWidth={3} fill="url(#colorNoite)" fillOpacity={0.1} dot={{ r: 4, fill: '#8b5cf6' }} />
                          <Area name="Sábado" type="linear" dataKey="sabado" stroke="#10b981" strokeWidth={3} fill="url(#colorSabado)" fillOpacity={0.1} dot={{ r: 4, fill: '#10b981' }} />
                          <Area name="Geral" type="linear" dataKey="geral" stroke="#3b82f6" strokeWidth={4} fill="url(#colorTotal)" fillOpacity={0.2} dot={{ r: 5, fill: '#3b82f6', stroke: darkMode ? '#0f172a' : '#fff' }} activeDot={{ r: 7 }} />
                        </AreaChart>
                      </ResponsiveContainer>
                    )}
                    {isLeaderMode && (
                      <div className="flex flex-col items-center justify-center h-full text-slate-500 italic font-bold">
                        <LineIcon size={48} className="mb-4 opacity-20" />
                        <p>Análise de frequência detalhada disponível no Histórico.</p>
                      </div>
                    )}
                  </div>
                </div>

                {!isLeaderMode && chartData.length > 0 && (
                  <div className={`${t.card} lg:col-span-12 border rounded-3xl p-8 animate-in fade-in slide-in-from-bottom-4 duration-700`}>
                    <div className="flex justify-between items-center mb-6">
                      <h3 className="text-[12px] font-black uppercase tracking-widest flex items-center gap-2 text-slate-500">
                        <ClipboardList size={16} /> Resumo Numérico (Últimos Cultos)
                      </h3>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left">
                        <thead>
                          <tr className="border-b border-white/5">
                            <th className="px-6 py-4 text-[9px] font-black uppercase tracking-widest text-slate-500">Data</th>
                            <th className="px-6 py-4 text-[9px] font-black uppercase tracking-widest text-amber-500 text-center">Manhã</th>
                            <th className="px-6 py-4 text-[9px] font-black uppercase tracking-widest text-purple-500 text-center">Noite</th>
                            <th className="px-6 py-4 text-[9px] font-black uppercase tracking-widest text-emerald-500 text-center">Sábado</th>
                            <th className="px-6 py-4 text-[9px] font-black uppercase tracking-widest text-blue-500 text-right">Total Geral</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5">
                          {[...chartData].reverse().slice(0, 5).map((r, i) => (
                            <tr key={i} onClick={() => handleEditResumo(r.date)} className="hover:bg-white/5 transition-all group cursor-pointer" title="Clique para editar as contagens deste culto">
                              <td className="px-6 py-4">
                                <p className="text-sm font-black italic uppercase tracking-tighter group-hover:text-blue-500 transition-colors">{r.fullDate}</p>
                              </td>
                              <td className="px-6 py-4 text-center font-black text-amber-500/80">{r.manha}</td>
                              <td className="px-6 py-4 text-center font-black text-purple-500/80">{r.noite}</td>
                              <td className="px-6 py-4 text-center font-black text-emerald-500/80">{r.sabado}</td>
                              <td className="px-6 py-4 text-right">
                                <span className="bg-blue-600/10 text-blue-500 px-4 py-1.5 rounded-full font-black text-xs italic shadow-lg shadow-blue-600/5 border border-blue-500/10">
                                  {r.geral}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'dashboard' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-9 gap-3">
                <StatCard label="Membros" value={stats.total} icon={<Users size={16} />} color="blue" dark={darkMode} onClick={() => { setActiveTab('reports'); setAnalyticsFilter('all'); }} />
                <StatCard label="Ambos" value={stats.both} icon={<ShieldCheck size={16} />} color="emerald" dark={darkMode} onClick={() => { setActiveTab('reports'); setAnalyticsFilter('both'); }} />
                <StatCard label="Só Célula" value={stats.onlyCell} icon={<Home size={16} />} color="blue" dark={darkMode} onClick={() => { setActiveTab('reports'); setAnalyticsFilter('only-cell'); }} />
                <StatCard label="Só Culto" value={stats.onlyCulto} icon={<Star size={16} />} color="purple" dark={darkMode} onClick={() => { setActiveTab('reports'); setAnalyticsFilter('only-culto'); }} />
                <StatCard label="Faltou Culto" value={stats.absentCulto} icon={<Activity size={16} />} color="red" dark={darkMode} onClick={() => { setActiveTab('reports'); setAnalyticsFilter('absent-culto'); }} />
                <StatCard label="Faltou Célula" value={stats.absentCell} icon={<Clock size={16} />} color="orange" dark={darkMode} onClick={() => { setActiveTab('reports'); setAnalyticsFilter('absent-cell'); }} />
                <StatCard label="Ausente Ambos" value={stats.none} icon={<UserMinus size={16} />} color="red" dark={darkMode} onClick={() => { setActiveTab('reports'); setAnalyticsFilter('none'); }} />
                <StatCard label="Visitantes" value={stats.visitors} icon={<Star size={16} />} color="pink" dark={darkMode} onClick={() => { setActiveTab('reports'); setAnalyticsFilter('visitors'); }} />
                <StatCard label="Células" value={cells.length} icon={<MapPin size={16} />} color="indigo" dark={darkMode} />
              </div>

              {/* Alerta Estratégico no Dashboard Principal do Pastor */}
              {cells.some(c => members.some(m => m.outros && Number(m.cell_id) === Number(c.id))) && (
                <div className="p-4 rounded-2xl bg-gradient-to-r from-pink-500/10 via-purple-500/5 to-transparent border border-pink-500/20 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 animate-in fade-in slide-in-from-top-2 duration-500 text-left">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-pink-500/10 flex items-center justify-center text-pink-500 shrink-0 animate-pulse">
                      <Star size={20} />
                    </div>
                    <div>
                      <h4 className="text-xs font-black uppercase tracking-widest text-pink-500 flex items-center gap-2">
                        Atenção Pastoral: Células com Visitantes
                      </h4>
                      <p className="text-[9px] text-slate-400 font-bold mt-0.5">
                        As seguintes células registraram o acompanhamento de novos visitantes recentemente:
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 self-stretch sm:self-auto items-center">
                    {cells.filter(c => members.some(m => m.outros && Number(m.cell_id) === Number(c.id))).map(c => {
                      const count = members.filter(m => m.outros && Number(m.cell_id) === Number(c.id)).length;
                      return (
                        <button
                          key={c.id}
                          onClick={() => { setActiveCell(c); setIsLeaderMode(true); setActiveTab('leader-dashboard'); }}
                          className="px-2.5 py-1 rounded-lg bg-pink-500/20 text-pink-300 border border-pink-500/30 text-[9px] font-black uppercase tracking-wider hover:bg-pink-500 hover:text-white transition-all flex items-center gap-1"
                        >
                          {c.name} <span className="bg-black/20 px-1.5 py-0.5 rounded-full text-[8px]">{count}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Alerta Estratégico de Ausências no Dashboard Principal do Pastor */}
              {cells.some(c => members.some(m => !m.outros && !m.attended_cell && Number(m.cell_id) === Number(c.id))) && (
                <div className="p-4 rounded-2xl bg-gradient-to-r from-orange-500/10 via-red-500/5 to-transparent border border-orange-500/20 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 animate-in fade-in slide-in-from-top-2 duration-500 text-left mt-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-orange-500/10 flex items-center justify-center text-orange-500 shrink-0">
                      <UserMinus size={20} />
                    </div>
                    <div>
                      <h4 className="text-xs font-black uppercase tracking-widest text-orange-500 flex items-center gap-2">
                        Atenção Pastoral: Alertas de Ausência
                      </h4>
                      <p className="text-[9px] text-slate-400 font-bold mt-0.5">
                        Células com membros que faltaram na reunião (ordenadas por quantidade de faltas):
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 self-stretch sm:self-auto items-center">
                    {cells.map(c => {
                      const count = members.filter(m => !m.outros && !m.attended_cell && Number(m.cell_id) === Number(c.id)).length;
                      return { ...c, count };
                    }).filter(c => c.count > 0).sort((a, b) => b.count - a.count).map(c => (
                        <button
                          key={c.id}
                          onClick={() => { setActiveCell(c); setIsLeaderMode(true); setActiveTab('leader-dashboard'); }}
                          className="px-2.5 py-1 rounded-lg bg-orange-500/20 text-orange-300 border border-orange-500/30 text-[9px] font-black uppercase tracking-wider hover:bg-orange-500 hover:text-white transition-all flex items-center gap-1"
                        >
                          {c.name} <span className="bg-black/20 px-1.5 py-0.5 rounded-full text-[8px]">{c.count}</span>
                        </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Alerta Estratégico de Células Desatualizadas no Dashboard Principal do Pastor */}
              {(() => {
                const getSundayStr = (offsetDays = 0) => {
                  const d = new Date();
                  d.setDate(d.getDate() - d.getDay() + offsetDays);
                  const y = d.getFullYear();
                  const m = String(d.getMonth() + 1).padStart(2, '0');
                  const day = String(d.getDate()).padStart(2, '0');
                  return `${y}-${m}-${day}`;
                };
                const currentSunday = getSundayStr(0);

                const outdatedCells = cells.filter(c => {
                  let lastUpdateDate = null;
                  attendance.forEach(a => {
                    if (String(a.cell_id) === String(c.id)) {
                      if (!lastUpdateDate || a.date > lastUpdateDate) lastUpdateDate = a.date;
                    }
                  });
                  return !lastUpdateDate || lastUpdateDate < currentSunday;
                });

                if (outdatedCells.length === 0) return null;

                return (
                  <div className="p-4 rounded-2xl bg-gradient-to-r from-rose-500/10 via-red-500/5 to-transparent border border-rose-500/20 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 animate-in fade-in slide-in-from-top-2 duration-500 text-left mt-4">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-rose-500/10 flex items-center justify-center text-rose-500 shrink-0">
                        <AlertTriangle size={20} />
                      </div>
                      <div>
                        <h4 className="text-xs font-black uppercase tracking-widest text-rose-500 flex items-center gap-2">
                          Atenção Pastoral: Células Desatualizadas
                        </h4>
                        <p className="text-[9px] text-slate-400 font-bold mt-0.5">
                          Células que não registraram dados na semana atual (desde o último domingo):
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5 self-stretch sm:self-auto items-center">
                      {outdatedCells.map(c => {
                        let lastUpdateDate = null;
                        attendance.forEach(a => {
                          if (String(a.cell_id) === String(c.id)) {
                            if (!lastUpdateDate || a.date > lastUpdateDate) lastUpdateDate = a.date;
                          }
                        });
                        const previousSunday = getSundayStr(-7);
                        const isVeryOutdated = !lastUpdateDate || lastUpdateDate < previousSunday;

                        const leaderMember = members.find(m => m.name?.toLowerCase().trim() === c.leader?.toLowerCase().trim());
                        const targetEmail = c.login_email || leaderMember?.email;

                        return (
                          <div key={c.id} className="flex items-center">
                            <button
                              onClick={() => { setActiveCell(c); setIsLeaderMode(true); setActiveTab('leader-dashboard'); }}
                              className={`px-2.5 py-1 rounded-l-lg border-y border-l text-[9px] font-black uppercase tracking-wider transition-all flex items-center gap-1 ${isVeryOutdated ? 'bg-red-500/20 text-red-300 border-red-500/30 hover:bg-red-500 hover:text-white' : 'bg-rose-500/20 text-rose-300 border-rose-500/30 hover:bg-rose-500 hover:text-white'}`}
                            >
                              {c.name} {isVeryOutdated && <span className="bg-red-500 w-1.5 h-1.5 rounded-full animate-pulse ml-1" title="Mais de 1 semana atrasada" />}
                            </button>
                            <button
                              onClick={() => {
                                if (!targetEmail) {
                                  alert(`Não foi possível enviar: A célula ${c.name} não possui um e-mail de login configurado e o líder (${c.leader || 'Nome não definido'}) não tem e-mail na sua ficha de membro.`);
                                  return;
                                }
                                window.location.href = `mailto:${targetEmail}?subject=Relatório%20Semanal%20Pendente%20-%20Célula%20${encodeURIComponent(c.name)}&body=Olá%20${encodeURIComponent(c.leader || 'Líder')},%20a%20paz%20do%20Senhor.%0A%0ANotamos%20que%20o%20relatório%20da%20célula%20${encodeURIComponent(c.name)}%20ainda%20não%20foi%20inserido%20no%20sistema.%20Por%20favor,%20atualize%20assim%20que%20possível!`;
                              }}
                              className={`px-2 py-1 rounded-r-lg border-y border-r border-l border-l-black/20 text-[9px] font-black uppercase tracking-wider transition-all flex items-center justify-center ${isVeryOutdated ? 'bg-red-500/20 text-red-300 border-red-500/30 hover:bg-red-500 hover:text-white' : 'bg-rose-500/20 text-rose-300 border-rose-500/30 hover:bg-rose-500 hover:text-white'}`}
                              title="Cobrar por E-mail"
                            >
                              <Mail size={12} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                <div className={`${t.card} lg:col-span-4 border rounded-3xl p-6 flex flex-col items-center`}>
                  <h3 className="text-[9px] font-black uppercase mb-6 self-start tracking-widest flex items-center gap-2 text-slate-500"><PieIcon size={12} /> Fidelidade Global</h3>
                  <div className="h-[200px] w-full relative mb-6">
                    <ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={[
                      { name: 'Ambos', value: stats.both, color: '#3b82f6' },
                      { name: 'Só Célula', value: stats.onlyCell, color: '#10b981' },
                      { name: 'Só Culto', value: stats.onlyCulto, color: '#f59e0b' },
                      { name: 'Inativos', value: stats.none, color: '#475569' },
                    ].filter(d => d.value > 0)} innerRadius={55} outerRadius={75} paddingAngle={5} dataKey="value">{[
                      { color: '#3b82f6' }, { color: '#10b981' }, { color: '#f59e0b' }, { color: '#475569' }
                    ].map((e, i) => <Cell key={i} fill={e.color} stroke="none" />)}</Pie><Tooltip content={<CustomTooltip dark={darkMode} />} /></PieChart></ResponsiveContainer>
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-2xl font-black italic">{Math.round((stats.both / stats.total) * 100 || 0)}%</div>
                  </div>
                  <div className="w-full space-y-2 mt-auto">
                    {loyaltyData.map((item, i) => (
                      <div key={i} className="flex items-center justify-between p-2 rounded-xl hover:bg-white/5 transition-all">
                        <div className="flex items-center gap-2">
                          <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: item.color }} />
                          <span className="text-[10px] font-black uppercase italic tracking-tighter opacity-70">{item.name}</span>
                        </div>
                        <span className="text-xs font-black italic">{item.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className={`${t.card} lg:col-span-8 border rounded-3xl p-6 flex flex-col`}>
                  <div className="flex justify-between items-center mb-10">
                    <h3 className="text-[10px] font-black uppercase tracking-widest flex items-center gap-2 text-slate-500"><LineIcon size={12} /> Frequência Cultos (Lançamento Manual)</h3>
                    <div className="flex bg-white/5 p-1 rounded-xl border border-white/5">
                      {['Este Mês', '12m', '24m', 'Tudo'].map(f => (
                        <button key={f} onClick={() => setTimeFilter(f)} className={`px-3 py-1.5 rounded-lg text-[8px] font-black uppercase tracking-widest transition-all ${timeFilter === f ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/20' : 'text-slate-500 hover:text-white'}`}>{f}</button>
                      ))}
                    </div>
                  </div>
                  <div className="h-[250px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={chartData}>
                        <defs>
                          <linearGradient id="colorTotal" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
                            <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="#ffffff05" vertical={false} />
                        <XAxis dataKey="displayDate" stroke="#475569" fontSize={9} axisLine={false} tickLine={false} dy={10} interval={Math.ceil(chartData.length / 12)} />
                        <YAxis stroke="#475569" fontSize={9} axisLine={false} tickLine={false} width={30} domain={[0, 'auto']} />
                        <Tooltip content={<CustomTooltip dark={darkMode} />} />
                        <Area name="Manhã" type="monotone" dataKey="manha" stroke="#f59e0b" strokeWidth={2} fillOpacity={0} dot={{ r: 3, fill: '#f59e0b' }} />
                        <Area name="Noite" type="monotone" dataKey="noite" stroke="#a855f7" strokeWidth={2} fillOpacity={0} dot={{ r: 3, fill: '#a855f7' }} />
                        <Area name="Sábado" type="monotone" dataKey="sabado" stroke="#10b981" strokeWidth={2} fillOpacity={0} dot={{ r: 3, fill: '#10b981' }} />
                        <Area name="Geral" type="monotone" dataKey="geral" stroke="#3b82f6" strokeWidth={4} fill="url(#colorTotal)" fillOpacity={0.15} dot={{ r: 4, fill: '#3b82f6', stroke: darkMode ? '#0f172a' : '#fff' }} activeDot={{ r: 6 }} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="mt-10 pt-10 border-t border-white/5">
                    <div className="flex justify-between items-center mb-6">
                      <h3 className="text-[10px] font-black uppercase tracking-widest flex items-center gap-2 text-slate-500"><Users size={12} /> Presença vs Ausência em Cultos (Engajamento de Membros)</h3>
                    </div>
                    <div className="h-[250px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={leaderChartData}>
                          <defs>
                            <linearGradient id="colorPresente" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                              <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                            </linearGradient>
                            <linearGradient id="colorAusente" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#ef4444" stopOpacity={0.2} />
                              <stop offset="95%" stopColor="#ef4444" stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="#ffffff05" vertical={false} />
                          <XAxis dataKey="displayDate" stroke="#475569" fontSize={9} axisLine={false} tickLine={false} dy={10} interval={Math.ceil(leaderChartData.length / 12)} />
                          <YAxis stroke="#475569" fontSize={9} axisLine={false} tickLine={false} width={30} domain={[0, 'auto']} />
                          <Tooltip content={<CustomTooltip dark={darkMode} />} />
                          <Legend verticalAlign="top" height={36} content={({ payload }) => (
                            <div className="flex justify-center gap-4 mb-4">
                              {payload.map((entry, index) => (
                                <div key={index} className="flex items-center gap-1.5">
                                  <div className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color }} />
                                  <span className="text-[8px] font-black uppercase tracking-widest text-slate-400">{entry.value}</span>
                                </div>
                              ))}
                            </div>
                          )} />
                          <Area name="Presentes" type="monotone" dataKey="culto" stroke="#10b981" strokeWidth={2} fillOpacity={0} dot={{ r: 3, fill: '#10b981' }} />
                          <Area name="Ausentes" type="monotone" dataKey="ausentes" stroke="#ef4444" strokeWidth={2} fillOpacity={0} dot={{ r: 3, fill: '#ef4444' }} />
                          <Area name="Total" type="monotone" dataKey="total_members" stroke="#3b82f6" strokeWidth={4} fill="url(#colorPresente)" fillOpacity={0.15} dot={{ r: 4, fill: '#3b82f6' }} />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </div>
              </div>
              {(() => {
                if (currentBranch) return null;
                const lemeSectors = rawSectors.filter(s => (s.name || '').includes('[LEME]'));
                const lemeCells = rawCells.filter(c => lemeSectors.some(s => s.id === c.sector_id));
                const lemeMembers = rawMembers.filter(m => lemeCells.some(c => c.id === m.cell_id));
                const lemeReports = rawReports.filter(r => (r.notes || '').includes('[LEME]'));
                const latestLemeReport = lemeReports.length > 0 ? lemeReports[0] : null;

                return (
                  <div className={`mt-8 p-6 rounded-3xl border border-blue-500/10 ${darkMode ? 'bg-[#0f172a]' : 'bg-blue-50'}`}>
                    <div className="flex items-center justify-between mb-6">
                      <h2 className="text-xl font-black italic uppercase tracking-tighter text-blue-500">Congregação LEME</h2>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Resumo Separado</div>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                      <div className={`p-4 rounded-2xl ${darkMode ? 'bg-[#1e293b]' : 'bg-white'} border border-slate-500/10`}>
                        <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1">Células Leme</p>
                        <p className="text-3xl font-black italic tracking-tighter">{lemeCells.length}</p>
                      </div>
                      <div className={`p-4 rounded-2xl ${darkMode ? 'bg-[#1e293b]' : 'bg-white'} border border-slate-500/10`}>
                        <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1">Membros Leme</p>
                        <p className="text-3xl font-black italic tracking-tighter">{lemeMembers.length}</p>
                      </div>
                      <div className={`p-4 rounded-2xl ${darkMode ? 'bg-[#1e293b]' : 'bg-white'} border border-slate-500/10`}>
                        <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1">Último Culto Leme</p>
                        <p className="text-3xl font-black italic tracking-tighter">{latestLemeReport ? latestLemeReport.total : 0}</p>
                        <p className="text-[8px] uppercase text-slate-500 font-bold mt-1">
                          {latestLemeReport ? formatDate(latestLemeReport.date) : 'Nenhum registro'}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {activeTab === 'leader-dashboard' && isLeaderMode && activeCell && (
            <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
              <header>
                <h2 className="text-4xl font-black italic uppercase tracking-tighter">Saúde da Célula</h2>
                <p className="text-[10px] text-blue-500 font-black uppercase tracking-widest mt-1">Análise estratégica: {activeCell?.name}</p>
              </header>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <StatCard label="Total Membros" value={stats.total} icon={<Users size={16}/>} color="blue" dark={darkMode} />
                <StatCard label="100% Engajados" value={stats.both} icon={<ShieldCheck size={16}/>} color="emerald" dark={darkMode} />
                <StatCard label="Só Célula" value={stats.onlyCell} icon={<Home size={16}/>} color="amber" dark={darkMode} />
                <StatCard label="Só Culto" value={stats.onlyCulto} icon={<Star size={16}/>} color="purple" dark={darkMode} />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                {/* Gráfico de Saúde (Fidelidade) */}
                <div className={`${t.card} lg:col-span-4 border rounded-3xl p-6 flex flex-col items-center`}>
                  <h3 className="text-[10px] font-black uppercase text-slate-500 mb-6 tracking-widest self-start flex items-center gap-2"><PieIcon size={12} /> Engajamento Semanal</h3>
                  <div className="h-[200px] w-full relative mb-6">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={[
                            { name: 'Ambos', value: stats.both, color: '#3b82f6' },
                            { name: 'Só Célula', value: stats.onlyCell, color: '#10b981' },
                            { name: 'Só Culto', value: stats.onlyCulto, color: '#f59e0b' },
                            { name: 'Inativos', value: stats.none, color: '#475569' },
                          ].filter(d => d.value > 0)}
                          innerRadius={55} outerRadius={75} paddingAngle={5} dataKey="value"
                        >
                          <Cell fill="#3b82f6" stroke="none" />
                          <Cell fill="#10b981" stroke="none" />
                          <Cell fill="#f59e0b" stroke="none" />
                          <Cell fill="#475569" stroke="none" />
                        </Pie>
                        <Tooltip content={<CustomTooltip dark={darkMode} />} />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-2xl font-black italic">{Math.round((stats.both / stats.total) * 100 || 0)}%</div>
                  </div>
                  <div className="w-full space-y-2">
                    {[
                      { name: 'Engajados', value: stats.both, color: '#3b82f6' },
                      { name: 'Fiel à Célula', value: stats.onlyCell, color: '#10b981' },
                      { name: 'Fiel ao Culto', value: stats.onlyCulto, color: '#f59e0b' },
                      { name: 'Inativos', value: stats.none, color: '#475569' },
                    ].map((item, i) => (
                      <div key={i} className="flex items-center justify-between p-2 rounded-xl hover:bg-white/5">
                        <div className="flex items-center gap-2">
                          <div className="w-2 h-2 rounded-full" style={{ backgroundColor: item.color }} />
                          <span className="text-[9px] font-black uppercase text-slate-500">{item.name}</span>
                        </div>
                        <span className="text-xs font-black italic">{item.value}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Gráfico de Cursos */}
                <div className={`${t.card} lg:col-span-8 border rounded-3xl p-6`}>
                  <h3 className="text-[10px] font-black uppercase text-slate-500 mb-6 tracking-widest flex items-center gap-2"><Activity size={12} /> Progresso em Cursos e Batismo</h3>
                  <div className="h-[250px] w-full mb-6">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={courseStats} layout="vertical" margin={{ left: 0, right: 30 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#ffffff05" vertical={false} />
                        <XAxis type="number" hide />
                        <YAxis dataKey="name" type="category" stroke="#475569" fontSize={8} axisLine={false} tickLine={false} width={100} />
                        <Tooltip content={<CustomTooltip dark={darkMode} />} />
                        <Bar dataKey="value" radius={[0, 4, 4, 0]} barSize={12}>
                          {courseStats.map((entry, index) => <Cell key={index} fill={entry.color} />)}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  {/* Membros em Alerta */}
                  <div className="pt-6 border-t border-white/5">
                    <h4 className="text-[10px] font-black uppercase text-red-500 mb-4 tracking-widest flex items-center gap-2">
                      <Activity size={14} className="animate-pulse" /> Membros em Alerta (3+ Faltas)
                    </h4>
                    <div className="space-y-2">
                      {filteredMembers.filter(m => hasAbsenceAlert(m)).length > 0 ? (
                        filteredMembers.filter(m => hasAbsenceAlert(m)).map(m => (
                          <div key={m.id} className="flex items-center justify-between p-3 bg-red-500/5 border border-red-500/10 rounded-xl">
                            <div>
                              <p className="text-xs font-black italic uppercase tracking-tighter">{m.name}</p>
                              <p className="text-[8px] text-slate-500 font-bold uppercase">{m.phone || 'Sem Telefone'}</p>
                            </div>
                            <span className="text-[8px] font-black bg-red-500 text-white px-2 py-1 rounded-full uppercase tracking-tighter">Crítico</span>
                          </div>
                        ))
                      ) : (
                        <p className="text-[9px] text-slate-500 font-bold uppercase italic">Nenhum membro em situação crítica. Parabéns!</p>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {(activeTab === 'members' || activeTab === 'leader-members') && (
            <div className="space-y-6">
              <header className="flex flex-wrap justify-between items-center gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="text-2xl font-black italic uppercase tracking-tighter">Membros</h2>
                  {isLeaderMode && activeCell && (
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-2 bg-blue-600/10 border border-blue-500/20 px-3 py-1.5 rounded-xl">
                        <span className="text-[7px] font-black uppercase text-blue-500/50">Célula</span>
                        <input 
                          type="date"
                          value={selectedMeetingDate || ''} 
                          onChange={(e) => setSelectedMeetingDate(e.target.value)}
                          className="bg-transparent text-[10px] font-black uppercase italic text-blue-500 outline-none cursor-pointer"
                        />
                      </div>
                      <div className="flex items-center gap-2 bg-emerald-600/10 border border-emerald-500/20 px-3 py-1.5 rounded-xl">
                        <span className="text-[7px] font-black uppercase text-emerald-500/50">Culto</span>
                        <input 
                          type="date"
                          value={selectedSundayDate || ''} 
                          onChange={(e) => setSelectedSundayDate(e.target.value)}
                          className="bg-transparent text-[10px] font-black uppercase italic text-emerald-500 outline-none cursor-pointer"
                        />
                      </div>
                    </div>
                  )}
                </div>
                {isLeaderMode && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => navigateTab('leader-attendance')} className="bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-3 rounded-xl font-black text-xs shadow-lg flex items-center gap-1.5">
                      <ClipboardList size={14} /> PRESENÇA / FALTA
                    </button>
                    <button type="button" onClick={() => setShowMemberForm(true)} className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-3 rounded-xl font-black text-xs shadow-lg">+ NOVO MEMBRO</button>
                  </div>
                )}
              </header>
              <div className="flex bg-white/5 p-1 rounded-xl border border-white/5 self-start mb-6 inline-flex flex-wrap gap-1">
                {['membros', 'oficiais', 'visitantes', 'consolidacao', 'todos'].map(f => (
                  <button 
                    key={f} 
                    onClick={() => setMemberTypeFilter(f)} 
                    className={`px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all ${memberTypeFilter === f ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/20' : 'text-slate-500 hover:text-white'}`}
                  >
                    {f === 'membros' ? 'Membros da Igreja' : f === 'todos' ? 'Ver Todos' : f === 'oficiais' ? 'Membros Oficiais' : f === 'visitantes' ? 'Visitantes' : 'Em Consolidação'}
                  </button>
                ))}
              </div>

              {!isLeaderMode && (
                <div className="flex flex-wrap gap-4 mb-6">
                  <div className={`${t.card} border rounded-xl flex items-center px-4 py-2 gap-3 min-w-[200px]`}>
                    <Users size={16} className="text-blue-500" />
                    <select value={filterCellId || ''} onChange={e => setFilterCellId(e.target.value ? Number(e.target.value) : null)} className={`bg-transparent font-black text-[10px] uppercase outline-none w-full italic ${darkMode ? '[&>option]:bg-slate-900 [&>option]:text-white' : '[&>option]:bg-white [&>option]:text-slate-900'}`}>
                      <option value="">Todas as Células</option>
                      {cells.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </div>
                  <div className={`${t.card} border rounded-xl flex items-center px-4 py-2 gap-3 flex-1 min-w-[200px]`}>
                    <Menu size={16} className="text-slate-500" />
                    <input type="text" placeholder="BUSCAR POR NOME..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} className="bg-transparent font-black text-[10px] uppercase outline-none w-full italic" />
                  </div>
                </div>
              )}

              <div className={`${t.card} border rounded-2xl overflow-x-auto`}>
                <table className="w-full text-left min-w-[600px]">
                  <thead className={`${t.tableHead} border-b ${t.border}`}>
                    <tr>
                      <th className="px-6 py-4 text-[9px] font-black uppercase">Membro</th>
                      <th className="px-6 py-4 text-right text-[9px] font-black uppercase">Ações</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${t.border}`}>
                    {filteredMembers.map(m => (
                      <tr key={m.id} className={t.hover}>
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-black italic uppercase tracking-tighter">{m.name}</p>
                            {m.pl && <span className="text-[7px] bg-indigo-500 text-white px-1 rounded font-black">PL</span>}
                            {hasAbsenceAlert(m) && (
                              <span className="flex items-center gap-1 bg-red-500 text-white px-2 py-0.5 rounded-full text-[7px] font-black animate-bounce shadow-lg shadow-red-500/40">
                                <Activity size={8} /> ALERTA: 3+ FALTAS
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-3 mt-0.5">
                            <p className="text-[9px] text-slate-500 font-bold">{m.phone || 'Sem Telefone'}</p>
                            {m.ministerios && <span className="text-[8px] bg-blue-600/20 text-blue-400 px-1.5 py-0.5 rounded font-black uppercase">DISC</span>}
                          </div>
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {m.membro_igreja && <span className="text-[6px] bg-emerald-500 text-white px-1 rounded font-black">OFICIAL</span>}
  {m.ecc && <span className="text-[7px] bg-blue-600/10 border border-blue-500/30 text-blue-400 px-1.5 py-0.5 rounded font-black uppercase">ECC</span>}
                            {m.bat && <span className="text-[7px] bg-emerald-600/10 border border-emerald-500/30 text-emerald-400 px-1.5 py-0.5 rounded font-black uppercase">BAT</span>}
                            {m.integracao && <span className="text-[7px] bg-amber-600/10 border border-amber-500/30 text-amber-400 px-1.5 py-0.5 rounded font-black uppercase">FCC</span>}
                            {m.con && <span className="text-[7px] bg-red-600/10 border border-red-500/30 text-red-400 px-1.5 py-0.5 rounded font-black uppercase">CON</span>}
                            {m.maturidade && <span className="text-[7px] bg-purple-600/10 border border-purple-500/30 text-purple-400 px-1.5 py-0.5 rounded font-black uppercase">TMC</span>}
                            {m.ctl && <span className="text-[7px] bg-slate-600/10 border border-slate-500/30 text-slate-400 px-1.5 py-0.5 rounded font-black uppercase">MSD</span>}
                            {m.outros && (
                              <span className={`text-[7px] px-1.5 py-0.5 rounded font-black uppercase border flex items-center gap-1 ${getVisitorConsecutiveAttendances(m) >= 6 ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400 animate-pulse' : 'bg-pink-600/10 border-pink-500/30 text-pink-400'}`}>
                                VS: {getVisitorConsecutiveAttendances(m)}/6
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="flex justify-end gap-2">
                            <button onClick={() => { setEditingId(m.id); setMemberForm(m); setShowMemberForm(true); }} className="text-blue-500/30 hover:text-blue-500 p-2"><Edit2 size={16} /></button>
                            <button onClick={() => deleteItem('members', m.id)} className="text-red-500/30 hover:text-red-500 p-2"><Trash2 size={16} /></button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'leader-attendance' && isLeaderMode && activeCell && (
            <div className="space-y-8 animate-in fade-in duration-500">
              <header className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                  <div>
                    <h2 className="text-3xl font-black italic uppercase tracking-tighter">Histórico de Frequência</h2>
                    <p className="text-[10px] text-blue-500 font-black uppercase tracking-widest mt-1">Visão 360Âº de presença nas últimas 15 semanas</p>
                  </div>
                  <div className="flex items-center gap-2 bg-blue-600/10 border border-blue-500/20 px-4 py-2 rounded-2xl">
                    <Calendar size={14} className="text-blue-500" />
                    <input 
                      type="date" 
                      value={historyRefDate} 
                      onChange={(e) => setHistoryRefDate(e.target.value)}
                      className="bg-transparent text-[10px] font-black uppercase italic text-blue-400 outline-none cursor-pointer"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {pendingAttendance.length > 0 && (
                    <div className="flex items-center gap-3 animate-in fade-in zoom-in duration-300">
                      <button 
                        onClick={saveHistoryAttendance} 
                        disabled={isSavingAttendance}
                        className="bg-emerald-600 text-white px-8 py-3 rounded-2xl font-black text-xs uppercase italic tracking-widest shadow-xl shadow-emerald-600/20 hover:scale-105 active:scale-95 transition-all flex items-center gap-2 border border-emerald-500/50 relative overflow-hidden group"
                      >
                        <div className="absolute inset-0 bg-white/10 translate-y-full group-hover:translate-y-0 transition-transform duration-300" />
                        {isSavingAttendance ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                        <span className="relative z-10">GRAVAR {pendingAttendance.length} ALTERAÇÕES</span>
                      </button>
                      <button 
                        onClick={() => { if(confirm('Descartar alterações não salvas?')) setPendingAttendance([]); }}
                        className="p-3 rounded-xl border border-red-500/20 text-red-500 hover:bg-red-500 hover:text-white transition-all"
                        title="Descartar"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  )}
                  <button 
                    onClick={() => setActiveTab('leader-dashboard')} 
                    className="bg-slate-800 border border-white/5 text-slate-300 px-6 py-3 rounded-2xl font-black text-[10px] uppercase italic tracking-widest hover:bg-slate-700 transition-all flex items-center gap-2"
                  >
                    <ArrowLeft size={14} /> VOLTAR AO PAINEL
                  </button>
                </div>
              </header>

              <div className="space-y-6">
                <h3 className="text-[10px] font-black uppercase text-slate-500 tracking-widest flex items-center gap-2"><Home size={12} /> Histórico de Reuniões de Célula</h3>
                <div className={`${t.card} border rounded-3xl overflow-hidden`}>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead className={`${t.tableHead} border-b ${t.border} sticky top-0 z-20`}>
                        <tr>
                          <th className={`px-6 py-5 text-[10px] font-black uppercase tracking-widest min-w-[150px] sticky left-0 z-30 ${darkMode ? 'bg-slate-900 border-white/5' : 'bg-slate-50 border-slate-200'} border-r shadow-[2px_0_5px_rgba(0,0,0,0.3)]`}>Nome do Membro</th>
                          {getCurrentMonthMeetingDates(activeCell.day_of_week || 'quarta', historyRefDate).map(d => (
                            <th key={d} className="px-1 py-5 text-center text-[8px] font-black uppercase text-slate-500 italic border-x border-white/5 min-w-[60px]">
                              <div className="text-blue-500 mb-1">{new Date(d + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</div>
                              {activeCell.day_of_week?.substring(0, 3) || 'Qua'}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${t.border}`}>
                        {members.filter(m => Number(m.cell_id) === Number(activeCell?.id)).map(m => {
                          const cellDates = getCurrentMonthMeetingDates(activeCell.day_of_week || 'quarta', historyRefDate);
                          return (
                            <tr key={m.id} className={t.hover}>
                              <td className={`px-6 py-4 sticky left-0 z-10 ${darkMode ? 'bg-slate-950' : 'bg-white'} border-r border-white/5 shadow-[2px_0_5px_rgba(0,0,0,0.3)]`}>
                                <p className="font-black italic uppercase text-xs tracking-tighter truncate w-32">{m.name}</p>
                                <div className="flex flex-wrap gap-1 mt-1">
                                  {m.membro_igreja && <span className="text-[6px] bg-emerald-500 text-white px-1 rounded font-black">OFICIAL</span>}
  {m.ecc && <span className="text-[6px] border border-blue-500/30 text-blue-500 px-1 rounded font-black">ECC</span>}
                                  {m.bat && <span className="text-[6px] border border-emerald-500/30 text-emerald-500 px-1 rounded font-black">BAT</span>}
                                  {m.integracao && <span className="text-[6px] border border-amber-500/30 text-amber-500 px-1 rounded font-black">FCC</span>}
                                  {m.con && <span className="text-[6px] border border-red-500/30 text-red-500 px-1 rounded font-black">CON</span>}
                                  {m.maturidade && <span className="text-[6px] border border-purple-500/30 text-purple-500 px-1 rounded font-black">TMC</span>}
                                </div>
                              </td>
                              {cellDates.map(d => {
                                const att = attendance.find(a => a.member_id === m.id && a.date === d);
                                const status = att?.status;
                                return (
                                  <td key={d} className="px-1 py-4 text-center border-x border-white/5">
                                    <button 
                                      onClick={() => toggleHistoryAttendance(m.id, activeCell?.id, d)}
                                      className={`w-7 h-7 rounded-lg flex items-center justify-center font-black text-[10px] transition-all hover:scale-110 relative ${status === 'P' ? 'bg-emerald-600 text-white shadow-lg' : status === 'F' ? 'bg-red-600 text-white shadow-lg' : 'bg-slate-800 text-slate-600'}`}
                                    >
                                      {status || '-'}
                                      {pendingAttendance.some(p => p.member_id === m.id && p.date === d) && (
                                        <div className="absolute -top-1 -right-1 w-2 h-2 bg-blue-500 rounded-full border border-white animate-pulse" />
                                      )}
                                    </button>
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <div className="space-y-6 mt-10">
                <h3 className="text-[10px] font-black uppercase text-slate-500 tracking-widest flex items-center gap-2"><Sun size={12} /> Histórico de Presença nos Cultos</h3>
                <div className={`${t.card} border rounded-3xl overflow-hidden`}>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead className={`${t.tableHead} border-b ${t.border} sticky top-0 z-20`}>
                        <tr>
                          <th className={`px-6 py-5 text-[10px] font-black uppercase tracking-widest min-w-[150px] sticky left-0 z-30 ${darkMode ? 'bg-slate-900 border-white/5' : 'bg-slate-50 border-slate-200'} border-r shadow-[2px_0_5px_rgba(0,0,0,0.3)]`}>Nome do Membro</th>
                          {getCurrentMonthMeetingDates('domingo', historyRefDate).map(d => (
                            <th key={d} className="px-1 py-5 text-center text-[8px] font-black uppercase text-slate-500 italic border-x border-white/5 min-w-[60px]">
                              <div className="text-emerald-500 mb-1">{new Date(d + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</div>
                              Dom
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${t.border}`}>
                        {members.filter(m => Number(m.cell_id) === Number(activeCell?.id)).map(m => {
                          const sundayDates = getCurrentMonthMeetingDates('domingo', historyRefDate);
                          return (
                            <tr key={m.id} className={t.hover}>
                              <td className={`px-6 py-4 sticky left-0 z-10 ${darkMode ? 'bg-slate-950' : 'bg-white'} border-r border-white/5 shadow-[2px_0_5px_rgba(0,0,0,0.3)]`}>
                                <p className="font-black italic uppercase text-xs tracking-tighter truncate w-32">{m.name}</p>
                                <div className="flex flex-wrap gap-1 mt-1">
                                  {m.membro_igreja && <span className="text-[6px] bg-emerald-500 text-white px-1 rounded font-black">OFICIAL</span>}
  {m.ecc && <span className="text-[6px] border border-blue-500/30 text-blue-500 px-1 rounded font-black">ECC</span>}
                                  {m.bat && <span className="text-[6px] border border-emerald-500/30 text-emerald-500 px-1 rounded font-black">BAT</span>}
                                  {m.integracao && <span className="text-[6px] border border-amber-500/30 text-amber-500 px-1 rounded font-black">FCC</span>}
                                  {m.con && <span className="text-[6px] border border-red-500/30 text-red-500 px-1 rounded font-black">CON</span>}
                                  {m.maturidade && <span className="text-[6px] border border-purple-500/30 text-purple-500 px-1 rounded font-black">TMC</span>}
                                </div>
                              </td>
                              {sundayDates.map(d => {
                                const att = attendance.find(a => a.member_id === m.id && a.date === d);
                                const status = att?.status;
                                return (
                                  <td key={d} className="px-1 py-4 text-center border-x border-white/5">
                                    <button 
                                      onClick={() => toggleHistoryAttendance(m.id, activeCell?.id, d)}
                                      className={`w-7 h-7 rounded-lg flex items-center justify-center font-black text-[10px] transition-all hover:scale-110 relative ${status === 'P' ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/20' : status === 'F' ? 'bg-red-600 text-white shadow-lg' : 'bg-slate-800 text-slate-600'}`}
                                    >
                                      {status || '-'}
                                      {pendingAttendance.some(p => p.member_id === m.id && p.date === d) && (
                                        <div className="absolute -top-1 -right-1 w-2 h-2 bg-blue-500 rounded-full border border-white animate-pulse" />
                                      )}
                                    </button>
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}

          {(activeTab === 'culto-geral' || activeTab === 'leader-culto') && (
            <div className="space-y-8">
              <header className="flex flex-col gap-1">
                    <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                      <div>
                        <h2 className="text-2xl font-black italic uppercase tracking-tighter">Frequência nos Cultos</h2>
                        <p className="text-blue-500 text-[10px] font-black uppercase tracking-widest">Monitoramento do Domingo</p>
                      </div>
                      <div className="flex items-center gap-2 bg-blue-600/10 border border-blue-500/20 px-4 py-2 rounded-2xl">
                        <Calendar size={14} className="text-blue-500" />
                        <input 
                          type="date" 
                          value={historyRefDate} 
                          onChange={(e) => setHistoryRefDate(e.target.value)}
                          className="bg-transparent text-[10px] font-black uppercase italic text-blue-400 outline-none cursor-pointer"
                        />
                      </div>
                    </div>
              </header>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className={`${t.card} p-6 border rounded-2xl`}>
                  <p className="text-[10px] font-black uppercase text-slate-500 tracking-widest mb-2">Total no Culto</p>
                  <div className="flex items-baseline gap-2">
                    <p className="text-4xl font-black italic text-blue-500">{members.filter(m => !m.attended_cult && (isLeaderMode ? m.cell_id === activeCell?.id : true)).length}</p>
                    <p className="text-slate-500 text-xs font-black uppercase italic">Pessoas</p>
                  </div>
                </div>
                <div className={`${t.card} p-6 border rounded-2xl`}>
                  <p className="text-[10px] font-black uppercase text-slate-500 tracking-widest mb-2">Faltaram</p>
                  <div className="flex items-baseline gap-2">
                    <p className="text-4xl font-black italic text-red-500">{members.filter(m => m.attended_cult && (isLeaderMode ? m.cell_id === activeCell?.id : true)).length}</p>
                    <p className="text-slate-500 text-xs font-black uppercase italic">Pessoas</p>
                  </div>
                </div>
                <div className={`${t.card} p-6 border rounded-2xl`}>
                  <p className="text-[10px] font-black uppercase text-slate-500 tracking-widest mb-2">% de Engajamento</p>
                  <div className="flex items-baseline gap-2">
                    <p className="text-4xl font-black italic text-emerald-500">
                      {Math.round((members.filter(m => !m.attended_cult && (isLeaderMode ? m.cell_id === activeCell?.id : true)).length / (members.filter(m => isLeaderMode ? m.cell_id === activeCell?.id : true).length || 1)) * 100)}%
                    </p>
                  </div>
                </div>
              </div>

              <div className={`${t.card} border rounded-2xl overflow-hidden`}>
                <div className="p-4 border-b border-white/5 bg-white/5 flex justify-between items-center">
                  <h3 className="text-[10px] font-black uppercase tracking-widest italic text-slate-400">Lista de Chamada do Culto</h3>
                  <div className="flex flex-wrap items-center gap-3">
                    {pendingAttendance.length > 0 && (
                      <div className="flex items-center gap-2 animate-in fade-in zoom-in duration-300">
                        <button 
                          onClick={saveHistoryAttendance} 
                          disabled={isSavingAttendance}
                          className="bg-emerald-600 text-white px-4 py-1.5 rounded-lg font-black text-[8px] uppercase italic tracking-widest shadow-lg shadow-emerald-900/20 hover:scale-105 active:scale-95 transition-all flex items-center gap-2 border border-emerald-500/30"
                        >
                          {isSavingAttendance ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                          GRAVAR {pendingAttendance.length}
                        </button>
                        <button 
                          onClick={() => { if(confirm('Descartar alterações não salvas?')) setPendingAttendance([]); }}
                          className="p-1.5 rounded-lg border border-red-500/20 text-red-500 hover:bg-red-500 hover:text-white transition-all"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    )}
                    <button onClick={() => setShowVisitorModal(true)} className="bg-blue-600 text-white px-4 py-1.5 rounded-lg font-black text-[8px] uppercase italic tracking-widest flex items-center gap-2 hover:bg-blue-500 transition-all shadow-lg shadow-blue-900/20"><Users size={12}/> NOVO VISITANTE</button>
                    <button onClick={() => {
                      if (confirm('Marcar TODOS como presentes no culto?')) {
                        const sunday = getMeetingDates('domingo', historyRefDate).pop();
                        members.forEach(m => {
                          if (isLeaderMode ? m.cell_id === activeCell?.id : true) {
                            toggleHistoryAttendance(m.id, activeCell?.id, sunday);
                          }
                        });
                      }
                    }} className="text-[8px] font-black uppercase bg-blue-600/10 text-blue-500 px-3 py-1.5 rounded-lg border border-blue-500/20">Marcar Todos</button>
                    <button onClick={() => {
                      if (confirm('Limpar TODA a frequência de culto?')) {
                        const sunday = getMeetingDates('domingo', historyRefDate).pop();
                        members.forEach(m => {
                          if (isLeaderMode ? m.cell_id === activeCell?.id : true) {
                            setAttendance(prev => prev.filter(a => !(a.member_id === m.id && a.date === sunday)));
                            setPendingAttendance(prev => {
                              const other = prev.filter(p => !(p.member_id === m.id && p.date === sunday));
                              return [...other, { member_id: m.id, cell_id: activeCell?.id, date: sunday, status: null }];
                            });
                          }
                        });
                      }
                    }} className="text-[8px] font-black uppercase bg-red-600/10 text-red-500 px-3 py-1.5 rounded-lg border border-red-500/20">Limpar Tudo</button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-slate-900/50 sticky top-0 z-10 border-b border-white/5">
                      <tr>
                        <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest min-w-[200px]">Membro</th>
                        {getCurrentMonthMeetingDates('domingo', historyRefDate).map(d => (
                          <th key={d} className="px-1 py-5 text-center text-[8px] font-black uppercase text-slate-500 italic">
                            <div className="text-blue-500 mb-1">{new Date(d + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</div>
                            Dom
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {members
                        .filter(m => isLeaderMode ? m.cell_id === activeCell?.id : true)
                        .sort((a, b) => a.name.localeCompare(b.name))
                        .map(m => {
                          const sundayDates = getCurrentMonthMeetingDates('domingo', historyRefDate);
                          return (
                            <tr key={m.id} className="hover:bg-white/5 transition-all">
                              <td className="px-6 py-4">
                                <p className="text-sm font-black italic uppercase tracking-tighter">{m.name}</p>
                                <div className="flex flex-wrap gap-1 mt-1">
                                  {m.membro_igreja && <span className="text-[6px] bg-emerald-500 text-white px-1 rounded font-black">OFICIAL</span>}
  {m.ecc && <span className="text-[6px] border border-blue-500/30 text-blue-500 px-1 rounded font-black">ECC</span>}
                                  {m.bat && <span className="text-[6px] border border-emerald-500/30 text-emerald-500 px-1 rounded font-black">BAT</span>}
                                  {m.integracao && <span className="text-[6px] border border-amber-500/30 text-amber-500 px-1 rounded font-black">FCC</span>}
                                  {m.con && <span className="text-[6px] border border-red-500/30 text-red-500 px-1 rounded font-black">CON</span>}
                                  {m.maturidade && <span className="text-[6px] border border-purple-500/30 text-purple-500 px-1 rounded font-black">TMC</span>}
                                </div>
                              </td>
                              {sundayDates.map(d => {
                                const att = attendance.find(a => a.member_id === m.id && a.date === d);
                                const status = att?.status;
                                return (
                                  <td key={d} className="px-1 py-4 text-center border-x border-white/5">
                                    <button 
                                      onClick={() => toggleHistoryAttendance(m.id, activeCell?.id, d)}
                                      className={`w-8 h-8 rounded-xl flex items-center justify-center font-black text-[10px] transition-all hover:scale-110 relative ${status === 'P' ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/20' : status === 'F' ? 'bg-red-600 text-white shadow-lg' : 'bg-slate-800 text-slate-600'}`}
                                    >
                                      {status || '-'}
                                      {pendingAttendance.some(p => p.member_id === m.id && p.date === d) && (
                                        <div className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-white rounded-full border-2 border-blue-600 animate-pulse" />
                                      )}
                                    </button>
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'reports' && (
            <div className="space-y-8">
              <header className="flex justify-between items-center">
                <div className="flex flex-col">
                  <h2 className="text-2xl font-black italic uppercase tracking-tighter">Inteligência de Dados</h2>
                  <p className="text-blue-500 text-[10px] font-black uppercase tracking-widest">Resumo Geral de Engajamento</p>
                </div>
                <div className="flex gap-3">
                  <button
                    onClick={exportToExcel}
                    className="bg-emerald-600/10 text-emerald-500 border border-emerald-500/30 px-6 py-3 rounded-xl font-black text-xs hover:bg-emerald-600 hover:text-white transition-all flex items-center gap-2"
                  >
                    <FileDown size={16} /> EXCEL
                  </button>
                  <button onClick={openReportForm} className="bg-emerald-600 hover:bg-emerald-500 text-white px-6 py-3 rounded-xl font-black text-xs shadow-lg shadow-emerald-900/20 transition-all flex items-center gap-2 group">
                    <ClipboardList size={20} className="group-hover:scale-110 transition-transform" />
                    <span>+ NOVO REGISTRO (AUTO)</span>
                  </button>
                </div>
              </header>

              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-9 gap-3">
                {[
                  { label: 'Membros', value: stats.total, color: 'text-white', filter: 'all' },
                  { label: 'Ambos', value: stats.both, color: 'text-emerald-500', filter: 'both' },
                  { label: 'Só Célula', value: stats.onlyCell, color: 'text-blue-400', filter: 'only-cell' },
                  { label: 'Só Culto', value: stats.onlyCult, color: 'text-purple-400', filter: 'only-culto' },
                  { label: 'Faltou Culto', value: stats.absentCult, color: 'text-red-400', filter: 'absent-culto' },
                  { label: 'Faltou Célula', value: stats.absentCell, color: 'text-orange-400', filter: 'absent-cell' },
                  { label: 'Ausente Ambos', value: stats.none, color: 'text-red-600', filter: 'none' },
                  { label: 'Visitantes', value: stats.visitors, color: 'text-pink-400', filter: 'visitors' },
                  { label: 'Células', value: cells.length, color: 'text-indigo-400', filter: null },
                ].map(kpi => (
                  <button
                    key={kpi.label}
                    onClick={() => kpi.filter && setAnalyticsFilter(analyticsFilter === kpi.filter ? null : kpi.filter)}
                    className={`${t.card} p-4 border rounded-2xl text-left hover:border-blue-500/50 transition-all ${analyticsFilter === kpi.filter ? 'ring-2 ring-blue-500/50 border-blue-500' : ''}`}
                  >
                    <p className="text-[8px] font-black uppercase text-slate-500 mb-1">{kpi.label}</p>
                    <p className={`text-xl font-black italic ${kpi.color}`}>{kpi.value}</p>
                  </button>
                ))}
              </div>

              {/* Lista Dinâmica de Membros Filtrada */}
              {analyticsFilter && analyticsFilter !== 'visitors' && (
                <div className={`${t.card} border rounded-2xl overflow-hidden animate-in fade-in slide-in-from-top-4 duration-300`}>
                  <div className="p-4 border-b border-white/5 bg-blue-600/5 flex justify-between items-center">
                    <h3 className="text-[10px] font-black uppercase tracking-widest text-blue-500 italic">
                      Lista: {
                        analyticsFilter === 'all' ? 'Todos os Membros' :
                          analyticsFilter === 'both' ? 'Comprometidos (Célula + Culto)' :
                            analyticsFilter === 'only-cell' ? 'Frequentes apenas na Célula' :
                              analyticsFilter === 'only-culto' ? 'Frequentes apenas no Culto' :
                                analyticsFilter === 'absent-culto' ? 'Ausentes no Culto' :
                                  analyticsFilter === 'absent-cell' ? 'Ausentes na Célula' :
                                      'Inativos (Ausentes em Ambos)'
                      }
                    </h3>
                    <button onClick={() => setAnalyticsFilter(null)} className="text-[8px] font-black uppercase text-slate-500 hover:text-white">Fechar ×</button>
                  </div>
                  <div className="max-h-[300px] overflow-y-auto custom-scrollbar-fine">
                    <table className="w-full text-left">
                      <tbody className="divide-y divide-white/5">
                        {members
                          .filter(m => {
                            if (isLeaderMode && activeCell && m.cell_id !== activeCell?.id) return false;
                            
                            const { isPresentCell, isPresentCult } = getMemberEngagement(m);

                            if (analyticsFilter === 'all') return m.membro_igreja === true;
                            if (analyticsFilter === 'only-cell') return isPresentCell && !isPresentCult;
                            if (analyticsFilter === 'only-culto') return !isPresentCell && isPresentCult;
                            if (analyticsFilter === 'both') return isPresentCell && isPresentCult;
                            if (analyticsFilter === 'none') return !isPresentCell && !isPresentCult;
                            if (analyticsFilter === 'absent-culto') return !isPresentCult;
                            if (analyticsFilter === 'absent-cell') return !isPresentCell;
                            return true;
                          })
                          .sort((a, b) => a.name.localeCompare(b.name))
                          .map(m => (
                            <tr key={m.id} className="hover:bg-white/5">
                              <td className="px-6 py-3">
                                <p className="text-xs font-black uppercase italic">{m.name}</p>
                                <p className="text-[8px] font-black text-slate-500 uppercase">{cells.find(c => c.id === m.cell_id)?.name || 'Sem Célula'}</p>
                              </td>
                              <td className="px-6 py-3 text-right">
                                <div className="flex justify-end items-center gap-3">
                                  <button onClick={() => { setEditingId(m.id); setMemberForm(m); setShowMemberForm(true); }} className="text-blue-500 hover:text-blue-400 font-black text-[8px] uppercase tracking-widest">Ver Ficha</button>
                                  <button onClick={() => deleteItem('members', m.id)} className="text-red-500/50 hover:text-red-500 p-1" title="Deletar Membro"><Trash2 size={14} /></button>
                                </div>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Painel Segmentado de Visitantes (Manhã, Noite, Sábado e Células) */}
              {analyticsFilter === 'visitors' && (
                <div className="space-y-4 animate-in fade-in slide-in-from-top-4 duration-300">
                  <div className={`${t.card} p-4 border rounded-2xl flex justify-between items-center bg-gradient-to-r from-pink-500/10 via-purple-500/5 to-transparent border-pink-500/20 text-left`}>
                    <div>
                      <h3 className="text-xs font-black uppercase tracking-widest text-pink-500 italic flex items-center gap-2">
                        <Star size={16} /> Painel de Visitantes Segmentados
                      </h3>
                      <p className="text-[9px] text-slate-400 font-bold mt-0.5">Separação de visitantes por culto de origem e acompanhamento nas células</p>
                    </div>
                    <button onClick={() => setAnalyticsFilter(null)} className="text-[8px] font-black uppercase text-slate-500 hover:text-white px-2.5 py-1 bg-white/5 rounded-lg border border-white/5 transition-all">Fechar ×</button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                    {[
                      { id: 'manha', title: 'Culto da Manhã', color: 'border-amber-500/20 bg-amber-500/5 text-amber-400', badgeBg: 'bg-amber-500/20 text-amber-300' },
                      { id: 'noite', title: 'Culto da Noite', color: 'border-purple-500/20 bg-purple-500/5 text-purple-400', badgeBg: 'bg-purple-500/20 text-purple-300' },
                      { id: 'sabado', title: 'Culto de Sábado', color: 'border-emerald-500/20 bg-emerald-500/5 text-emerald-400', badgeBg: 'bg-emerald-500/20 text-emerald-300' },
                      { id: 'celula', title: 'Células', color: 'border-blue-500/20 bg-blue-500/5 text-blue-400', badgeBg: 'bg-blue-500/20 text-blue-300' }
                    ].map(cat => {
                      const catVisitors = members.filter(m => {
                        if (!m.outros) return false;
                        if (isLeaderMode && activeCell && m.cell_id !== activeCell?.id) return false;
                        return getVisitorType(m) === cat.id;
                      }).sort((a, b) => a.name.localeCompare(b.name));

                      return (
                        <div key={cat.id} className={`${t.card} border rounded-2xl flex flex-col overflow-hidden ${cat.color}`}>
                          <div className="p-3 border-b border-white/5 flex justify-between items-center bg-white/5">
                            <span className="text-[10px] font-black uppercase tracking-wider">{cat.title}</span>
                            <span className={`text-[9px] font-black px-2 py-0.5 rounded-full ${cat.badgeBg}`}>{catVisitors.length}</span>
                          </div>
                          <div className="p-2 flex-1 max-h-[250px] overflow-y-auto custom-scrollbar-fine space-y-2 text-left">
                            {catVisitors.length === 0 ? (
                              <p className="text-[9px] text-slate-500 italic text-center py-4 uppercase font-bold">Nenhum visitante</p>
                            ) : cat.id === 'celula' ? (
                              // Sub-agrupado por Célula com Alerta de Visitante
                              Object.entries(
                                catVisitors.reduce((acc, m) => {
                                  const cName = cells.find(c => c.id === m.cell_id)?.name || 'Sem Célula Vinculada';
                                  if (!acc[cName]) acc[cName] = [];
                                  acc[cName].push(m);
                                  return acc;
                                }, {})
                              ).map(([cName, groupVisitors]) => (
                                <div key={cName} className="p-2 rounded-xl bg-white/5 border border-white/5 space-y-1.5">
                                  <div className="flex items-center justify-between gap-1 pb-1 border-b border-white/5">
                                    <span className="text-[9px] font-black uppercase tracking-wider text-pink-400 flex items-center gap-1">
                                      {cName !== 'Sem Célula Vinculada' && <span className="w-1.5 h-1.5 rounded-full bg-pink-500 animate-pulse shrink-0" />}
                                      {cName}
                                    </span>
                                    {cName !== 'Sem Célula Vinculada' && (
                                      <span className="text-[7px] font-black uppercase bg-pink-500/20 text-pink-300 px-1.5 py-0.5 rounded border border-pink-500/30">
                                        Alerta Visitante
                                      </span>
                                    )}
                                  </div>
                                  {groupVisitors.map(m => (
                                    <div key={m.id} className="flex justify-between items-center pl-1">
                                      <p className="text-[10px] font-black uppercase italic text-white truncate pr-1">{m.name}</p>
                                      <button 
                                        onClick={() => { setEditingId(m.id); setMemberForm(m); setShowMemberForm(true); }}
                                        className="text-[8px] font-black uppercase tracking-widest text-blue-400 hover:text-blue-300 shrink-0"
                                      >
                                        Ficha
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              ))
                            ) : (
                              catVisitors.map(m => {
                                const mCell = cells.find(c => c.id === m.cell_id);
                                return (
                                  <div key={m.id} className="p-2 rounded-xl bg-white/5 hover:bg-white/10 transition-all flex justify-between items-center border border-white/5">
                                    <div className="min-w-0 flex-1 pr-2">
                                      <p className="text-[11px] font-black uppercase italic truncate text-white">{m.name}</p>
                                      <p className="text-[8px] text-slate-400 font-bold uppercase truncate">
                                        {mCell?.name || 'Sem Célula'}
                                      </p>
                                    </div>
                                    <button 
                                      onClick={() => { setEditingId(m.id); setMemberForm(m); setShowMemberForm(true); }}
                                      className="text-[8px] font-black uppercase tracking-widest text-blue-400 hover:text-blue-300 shrink-0 bg-blue-500/10 px-2 py-1 rounded-lg"
                                    >
                                      Ficha
                                    </button>
                                  </div>
                                );
                              })
                            )}
                          </div>
                          {cat.id === 'celula' && cells.some(c => members.some(m => m.outros && Number(m.cell_id) === Number(c.id))) && (
                            <div className="p-2 bg-pink-500/10 border-t border-pink-500/20 text-[8px] font-black uppercase text-pink-400 text-center animate-pulse flex items-center justify-center gap-1">
                              <Star size={10} /> Alerta: Célula(s) com Visitante(s) Ativa(s)
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Gráfico de Distribuição */}
                <div className={`${t.card} p-6 border rounded-2xl flex flex-col items-center`}>
                  <h3 className="text-[10px] font-black uppercase text-slate-500 mb-6 tracking-widest self-start">Distribuição de Frequência</h3>
                  <div className="w-full h-[200px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={[
                            { name: 'Ambos', value: stats.both, color: '#10b981' },
                            { name: 'Só Célula', value: stats.onlyCell, color: '#f59e0b' },
                            { name: 'Só Culto', value: stats.onlyCult, color: '#a855f7' },
                            { name: 'Inativos', value: stats.none, color: '#ef4444' },
                          ].filter(d => d.value > 0)}
                          cx="50%"
                          cy="50%"
                          innerRadius={60}
                          outerRadius={80}
                          paddingAngle={5}
                          dataKey="value"
                        >
                          <Cell fill="#10b981" />
                          <Cell fill="#f59e0b" />
                          <Cell fill="#a855f7" />
                          <Cell fill="#ef4444" />
                        </Pie>
                        <Tooltip contentStyle={{ backgroundColor: '#0f172a', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '12px' }} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Histórico de Relatórios Manuais */}
                <div className="lg:col-span-2 space-y-4">
                  <h3 className="text-[10px] font-black uppercase text-slate-500 tracking-widest">Registros de Culto</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {reports.map(r => (
                      <div key={r.id} className={`${t.card} border rounded-2xl p-5 relative group hover:border-blue-500/30 transition-all overflow-hidden`}>
                        <div className="flex justify-between items-center mb-4">
                          <div className="flex items-center gap-3">
                            <div className="bg-blue-600/10 p-2 rounded-lg text-blue-500"><Calendar size={18} /></div>
                            <p className="text-xs font-black italic tracking-tighter uppercase">{new Date(r.date + 'T12:00:00').toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' })}</p>
                          </div>
                          <div className="bg-white/5 px-3 py-1 rounded-lg border border-white/5">
                            <p className="text-lg font-black tracking-tighter text-blue-500">{r.total || 0}</p>
                            <p className="text-[6px] font-black uppercase tracking-[0.2em] text-slate-500 text-center">TOTAL</p>
                          </div>
                        </div>
                        
                        <div className="grid grid-cols-3 gap-2 border-t border-white/5 pt-4">
                          <div className="text-center"><p className="text-[10px] font-black">{r.frequenters || 0}</p><p className="text-[6px] text-slate-500 uppercase font-bold">Freq.</p></div>
                          <div className="text-center border-x border-white/5"><p className="text-[10px] font-black">{r.visitors || 0}</p><p className="text-[6px] text-slate-500 uppercase font-bold">Visit.</p></div>
                          <div className="text-center"><p className="text-[10px] font-black">{r.members || 0}</p><p className="text-[6px] text-slate-500 uppercase font-bold">Memb.</p></div>
                        </div>

                        <button
                          onClick={() => deleteItem('reports', r.id)}
                          className={`absolute -right-10 group-hover:right-2 top-2 p-2 ${darkMode ? 'text-red-500/50' : 'text-red-400'} hover:bg-red-500 hover:text-white rounded-lg transition-all`}
                          title="Excluir Registro"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'cells' && (
            <div className="space-y-6">
              <header className="flex justify-between items-center">
                <div className="flex flex-col">
                  <h2 className="text-2xl font-black italic uppercase tracking-tighter">Células</h2>
                  {filterSectorId && (
                    <button onClick={() => setFilterSectorId(null)} className="text-[9px] font-black uppercase text-blue-500 hover:text-blue-400 flex items-center gap-1 mt-1">
                      Setor: {sectors.find(s => s.id === filterSectorId)?.name} (Limpar ×)
                    </button>
                  )}
                </div>
                <button onClick={() => setShowCellForm(true)} className="bg-indigo-600 text-white px-6 py-3 rounded-xl font-black text-xs shadow-lg">+ NOVA CÉLULA</button>
              </header>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {cells.filter(cell => !filterSectorId || Number(cell.sector_id) === filterSectorId).map(cell => {
                  let lastUpdateDate = null;
                  attendance.forEach(a => {
                    if (String(a.cell_id) === String(cell.id)) {
                      if (!lastUpdateDate || a.date > lastUpdateDate) {
                        lastUpdateDate = a.date;
                      }
                    }
                  });

                  const getSundayStr = (offsetDays = 0) => {
                    const d = new Date();
                    d.setDate(d.getDate() - d.getDay() + offsetDays);
                    const y = d.getFullYear();
                    const m = String(d.getMonth() + 1).padStart(2, '0');
                    const day = String(d.getDate()).padStart(2, '0');
                    return `${y}-${m}-${day}`;
                  };

                  const currentSunday = getSundayStr(0);
                  const previousSunday = getSundayStr(-7);

                  let statusColor = "bg-red-500/5 border-red-500/10 text-red-400";
                  let dotColor = "bg-red-500";
                  let badgeText = "Desatualizada";

                  if (lastUpdateDate >= currentSunday) {
                    statusColor = "bg-emerald-500/5 border-emerald-500/10 text-emerald-400";
                    dotColor = "bg-emerald-500";
                    badgeText = "Atualizada";
                  } else if (lastUpdateDate >= previousSunday) {
                    statusColor = "bg-amber-500/5 border-amber-500/10 text-amber-400";
                    dotColor = "bg-amber-500";
                    badgeText = "Atenção";
                  } else if (lastUpdateDate) {
                    statusColor = "bg-red-500/5 border-red-500/10 text-red-400";
                    dotColor = "bg-red-500";
                    badgeText = "Desatualizada";
                  } else {
                    statusColor = "bg-slate-500/5 border-slate-500/10 text-slate-400";
                    dotColor = "bg-slate-500";
                    badgeText = "Sem Dados";
                  }

                  const formattedDate = lastUpdateDate ? lastUpdateDate.split('-').reverse().join('/') : '--/--/----';

                  return (
                    <div key={cell.id} className={`${t.card} border rounded-2xl p-6 flex flex-col group hover:border-blue-500/30 transition-all`}>
                      <div className="flex justify-between items-start mb-4">
                        <div className="w-10 h-10 bg-blue-600/10 rounded-xl flex items-center justify-center text-blue-500 group-hover:bg-blue-600 group-hover:text-white transition-all shrink-0">
                          <Home size={20} />
                        </div>
                        <div className="flex flex-col items-end gap-1.5">
                          <span className={`text-[8px] font-black uppercase px-2.5 py-1 rounded-full border border-current/20 flex items-center gap-1.5 ${statusColor}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${dotColor} ${badgeText === 'Atualizada' ? '' : 'animate-pulse'}`} />
                            {badgeText}
                          </span>
                          {members.some(m => m.outros && Number(m.cell_id) === Number(cell.id)) && (
                            <span className="text-[8px] font-black uppercase px-2.5 py-0.5 rounded-full bg-orange-500 text-white shadow-md shadow-orange-500/20 animate-pulse tracking-widest shrink-0">
                              Visitante
                            </span>
                          )}
                        </div>
                      </div>
                      <h3 className="text-lg font-black uppercase italic mb-1 truncate">{cell.name}</h3>
                      <p className="text-blue-500 text-[9px] font-black uppercase mb-2">{cell.leader || 'Sem Líder'}</p>

                      <div className="grid grid-cols-2 gap-2 mb-3 border-t border-white/5 pt-4">
                        <div className="flex items-center justify-center gap-2 text-[11px] font-black uppercase text-blue-400 italic notranslate" translate="no">
                          <Calendar size={14} /> {cell.day_of_week || '---'}
                        </div>
                        <div className="flex items-center justify-center gap-2 text-[11px] font-black uppercase text-emerald-400 italic border-l border-white/5 notranslate" translate="no">
                          <Clock size={14} /> {cell.meeting_time || '---'}
                        </div>
                      </div>

                      {/* Bloco da Última Atualização Efetuada pelo Líder */}
                      <div className="bg-white/5 rounded-xl p-2.5 border border-white/5 flex justify-between items-center mb-4 mt-auto">
                        <span className="text-[8px] font-black uppercase tracking-widest text-slate-500">Última Atualização:</span>
                        <span className={`text-[10px] font-black italic ${lastUpdateDate ? 'text-white' : 'text-slate-600'}`}>{formattedDate}</span>
                      </div>

                      <div className="flex gap-2">
                        <button onClick={() => { const link = `${window.location.origin}${window.location.pathname}?${currentBranch ? 'branch=' + currentBranch.toLowerCase() + '&' : ''}cellId=${cell.id}`; safeCopyToClipboard(link); setCopiedId(cell.id); setTimeout(() => setCopiedId(null), 2000); }} className={`flex-1 py-2.5 rounded-lg flex items-center justify-center gap-2 font-black text-[8px] uppercase tracking-widest transition-all ${copiedId === cell.id ? 'bg-emerald-600 text-white' : 'bg-blue-600/10 text-blue-500'}`}>{copiedId === cell.id ? 'Copiado!' : 'Link Líder'}</button>
                        <button 
                          onClick={() => { setEditingCellId(cell.id); setCellForm(cell); setShowCellForm(true); }} 
                          className={`p-2.5 rounded-lg border ${darkMode ? 'border-white/10 text-white/50' : 'border-slate-200 text-slate-400'} hover:bg-blue-600/10 hover:text-blue-500 transition-all`}
                          title="Editar Célula"
                        >
                          <Edit2 size={12} />
                        </button>
                        <button 
                          onClick={() => { setActiveCell(cell); setIsLeaderMode(true); setActiveTab('leader-members'); }} 
                          className={`p-2.5 rounded-lg border ${darkMode ? 'border-white/10 text-white/50' : 'border-slate-200 text-slate-400'} hover:bg-blue-600/10 hover:text-blue-500 transition-all`}
                          title="Ver Dashboard do Líder"
                        >
                          <Eye size={12} />
                        </button>
                        <button 
                          onClick={() => deleteItem('cells', cell.id)} 
                          className={`p-2.5 rounded-lg ${darkMode ? 'text-red-500/30' : 'text-red-400'} hover:text-red-600 transition-all`}
                          title="Excluir Célula"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'sectors' && (
            <div className="space-y-6">
              <header className="flex justify-between items-center"><h2 className="text-2xl font-black italic uppercase tracking-tighter">Setores</h2><button onClick={() => setShowSectorForm(true)} className="bg-slate-700 text-white px-6 py-3 rounded-xl font-black text-xs">+ NOVO SETOR</button></header>
              <div className={`${t.card} border rounded-2xl overflow-hidden`}><table className="w-full text-left"><thead className={`${t.tableHead} border-b ${t.border}`}><tr><th className="px-6 py-4 text-[9px] font-black uppercase tracking-widest">Nome do Setor</th><th className="px-6 py-4 text-center text-[9px] font-black uppercase tracking-widest">Células</th><th className="px-6 py-4 text-right text-[9px] font-black uppercase tracking-widest">Ação</th></tr></thead><tbody className={`divide-y ${t.border}`}>{sectors.map(s => (<tr key={s.id} className={t.hover}><td className="px-6 py-4 text-lg font-black italic">{s.name}</td><td className="px-6 py-4 text-center">
                <button
                  onClick={() => { setFilterSectorId(s.id); setActiveTab('cells'); }}
                  className="bg-blue-600/10 text-blue-500 hover:bg-blue-600 hover:text-white px-4 py-1.5 rounded-full text-[9px] font-black uppercase italic transition-all cursor-pointer border border-blue-600/20 shadow-lg shadow-blue-600/5"
                >
                  {cells.filter(c => Number(c.sector_id) === s.id).length} Células
                </button>
              </td><td className="px-6 py-4 text-right">
                <button onClick={() => {
                  setSectorForm({ name: s.name, login_email: s.login_email || '', login_password: s.login_password || '' });
                  setEditingSectorId(s.id);
                  setShowSectorForm(true);
                }} className="text-blue-500 hover:text-blue-600 p-1 transition-all mr-2" title="Editar Setor"><Edit2 size={16} /></button>
                <button onClick={() => deleteItem('sectors', s.id)} className={`${darkMode ? 'text-red-500/20' : 'text-red-400'} hover:text-red-600 p-1 transition-all`} title="Excluir Setor"><Trash2 size={16} /></button>
              </td></tr>))}</tbody></table></div></div>)}
          {activeTab === 'attendance-report' && <AttendanceReport members={members} cells={cells} getMemberEngagement={getMemberEngagement} darkMode={darkMode} />}
          {activeTab === 'pastoral-report' && (
            <PastoralReport 
              members={members} 
              cells={cells} 
              sectors={sectors} 
              attendance={attendance}
              getMemberEngagement={getMemberEngagement} 
              darkMode={darkMode} 
              selectedSectors={selectedSectors}
              setSelectedSectors={setSelectedSectors}
            />
          )}
        </div>

        {/* Botão Flutuante de Salvar Frequência */}
        {isLeaderMode && pendingAttendance.length > 0 && (
          <div 
            className={`fixed z-[100] flex flex-col items-end gap-3 animate-in slide-in-from-right-10 duration-500 ${isDraggingFab ? 'opacity-90 scale-95 cursor-grabbing' : 'cursor-grab'}`}
            style={{ bottom: '2rem', right: '2rem', transform: `translate(${fabPos.x}px, ${fabPos.y}px)`, touchAction: 'none' }}
            onPointerDown={onPointerDownFab}
            onPointerMove={onPointerMoveFab}
            onPointerUp={onPointerUpFab}
            onPointerCancel={onPointerUpFab}
          >
            <div className="bg-emerald-600 text-white p-4 rounded-2xl shadow-2xl shadow-emerald-900/40 border border-emerald-400/30 flex items-center gap-4 transition-all" onClick={onClickFab}>
              <div className="flex flex-col">
                <span className="text-[10px] font-black uppercase tracking-widest opacity-70">Pendentes</span>
                <span className="text-xl font-black italic">{pendingAttendance.length} Registros</span>
              </div>
              <button 
                disabled={isSavingAttendance}
                className="w-12 h-12 bg-white text-emerald-600 rounded-xl flex items-center justify-center shadow-lg group-hover:rotate-12 transition-all"
              >
                {isSavingAttendance ? <Loader2 size={24} className="animate-spin" /> : <Check size={24} />}
              </button>
            </div>
            <p className="bg-slate-900/80 backdrop-blur-md text-[8px] font-black uppercase text-emerald-500 px-3 py-1 rounded-full border border-emerald-500/20">Clique para salvar as alterações agora</p>
          </div>
        )}
      </main>
      {showMemberForm && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-[100] flex items-center justify-center p-2 sm:p-4 overflow-hidden">
          <div className={`${darkMode ? 'bg-[#0f172a]' : 'bg-white'} w-full max-w-2xl max-h-[95vh] rounded-2xl border ${t.border} shadow-2xl flex flex-col relative`}>
            {/* Header */}
            <div className="p-6 border-b border-white/5 flex justify-between items-center shrink-0">
              <h2 className="text-2xl sm:text-3xl font-black italic uppercase tracking-tighter">{editingId ? 'EDITAR' : 'NOVO'} ; {activeCell?.name || 'MEMBRO'}</h2>
              <button onClick={() => { setShowMemberForm(false); setEditingId(null); setMemberForm({ name: '', email: '', phone: '', cell_id: '', status: 'active', cep: '', address: '', number: '', neighborhood: '', city: '', pl: false, ecc: false, bat: false, con: false, maturidade: false, ctl: false, ministerios: false, integracao: false, outros: false, membro_igreja: false, attended_cell: false, attended_cult: false }); }} className="p-2 text-slate-500 hover:text-white hover:bg-white/5 rounded-full transition-all"><X size={24} /></button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6 custom-scrollbar-fine">
              {memberForm.outros && (
                <div className="flex items-center gap-4 bg-emerald-500/10 border border-emerald-500/20 p-4 rounded-2xl mb-6">
                  <div className="w-12 h-12 bg-emerald-500/20 rounded-full flex items-center justify-center shrink-0">
                    <Star className="text-emerald-500" size={24} />
                  </div>
                  <div>
                    <p className="text-xs font-black uppercase tracking-tighter">Trilha de Consolidação do Visitante</p>
                    <p className="text-[9px] text-slate-400 font-bold">
                      {getVisitorConsecutiveAttendances(memberForm) >= 6 
                        ? 'ðŸš€ Atingiu a meta de 6+ presenças! Clique para convertê-lo em membro da célula.' 
                        : `Faltam ${Math.max(0, 6 - getVisitorConsecutiveAttendances(memberForm))} presenças seguidas para se tornar membro da célula.`}
                    </p>
                  </div>
                  <button 
                      type="button"
                      onClick={() => setMemberForm({ ...memberForm, outros: false })}
                      className="bg-emerald-500 hover:bg-emerald-400 text-white px-4 py-2 rounded-xl font-black text-[10px] uppercase tracking-widest shadow-lg shadow-emerald-500/20 transition-all active:scale-95 shrink-0 animate-bounce"
                    >
                      Promover a Membro da Célula
                    </button>
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-4">
                  <InputCompact label="NOME COMPLETO" value={memberForm.name} onChange={val => setMemberForm({ ...memberForm, name: val })} dark={darkMode} />
                  <InputCompact label="TELEFONE" value={memberForm.phone} onChange={val => setMemberForm({ ...memberForm, phone: val })} dark={darkMode} />
                  <div className="relative"><InputCompact label="CEP" value={memberForm.cep} onChange={val => { setMemberForm({ ...memberForm, cep: val }); handleCepSearch(val, 'member'); }} dark={darkMode} />{searchingCep && <Loader2 className="absolute right-3 top-7 text-blue-500 animate-spin" size={14} />}</div>
                  <InputCompact label="ENDEREÇO" value={memberForm.address} onChange={val => setMemberForm({ ...memberForm, address: val })} dark={darkMode} />
                  <div className="grid grid-cols-2 gap-4"><InputCompact label="NÂº" value={memberForm.number} onChange={val => setMemberForm({ ...memberForm, number: val })} dark={darkMode} /><InputCompact label="BAIRRO" value={memberForm.neighborhood} onChange={val => setMemberForm({ ...memberForm, neighborhood: val })} dark={darkMode} /></div>
                  <InputCompact label="CIDADE" value={memberForm.city} onChange={val => setMemberForm({ ...memberForm, city: val })} dark={darkMode} />
                  <CourseCheckCompact label="TEM DISCIPULADOR" checked={memberForm.ministerios} onChange={val => setMemberForm({ ...memberForm, ministerios: val })} dark={darkMode} />
                  {memberForm.outros && (
                    <div className="pt-2 border-t border-white/5">
                      <p className="text-[8px] font-black uppercase text-pink-500 tracking-[0.2em] mb-2">Onde nos visitou?</p>
                      <div className="grid grid-cols-2 gap-2">
                        {[
                          { id: 'manha', label: 'Culto Manhã', color: 'border-amber-500/30 text-amber-400 bg-amber-500/5' },
                          { id: 'noite', label: 'Culto Noite', color: 'border-purple-500/30 text-purple-400 bg-purple-500/5' },
                          { id: 'sabado', label: 'Culto Sábado', color: 'border-emerald-500/30 text-emerald-400 bg-emerald-500/5' },
                          { id: 'celula', label: 'Célula', color: 'border-blue-500/30 text-blue-400 bg-blue-500/5' }
                        ].map(item => {
                          const isActive = memberForm.status === item.id || (item.id === 'manha' && (!memberForm.status || memberForm.status === 'active'));
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => setMemberForm({ ...memberForm, status: item.id })}
                              className={`p-2 rounded-xl border font-black text-[9px] uppercase tracking-widest transition-all flex items-center justify-center gap-1.5 ${isActive ? 'bg-white/10 ring-2 ring-white/20 scale-105 shadow-md' : 'opacity-60 hover:opacity-100'} ${item.color}`}
                            >
                              {isActive && <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse shrink-0" />}
                              {item.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
                <div className="space-y-6">

                  {!isLeaderMode && (<div className={`${darkMode ? 'bg-white/5' : 'bg-slate-50'} p-3 rounded-xl border ${t.border}`}><p className="text-[8px] font-black text-slate-500 uppercase mb-2">CÉLULA</p><select value={memberForm.cell_id} onChange={e => setMemberForm({ ...memberForm, cell_id: e.target.value })} className={`w-full bg-transparent font-black text-sm outline-none ${darkMode ? '[&>option]:bg-slate-900 [&>option]:text-white' : '[&>option]:bg-white [&>option]:text-slate-900'}`}><option value="">Selecionar...</option>{cells.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>)}
                  <div className="space-y-2">
                    <p className="text-[8px] font-black text-slate-500 uppercase">Cursos</p>
                    <div className="grid grid-cols-1 gap-2">
                      {!isLeaderMode && (
    <div className="mb-4 p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl">
      <CourseCheckCompact 
        label="✅ MEMBRO OFICIAL DA IGREJA" 
        checked={memberForm.membro_igreja} 
        onChange={val => setMemberForm({ ...memberForm, membro_igreja: val })} 
        dark={darkMode} 
      />
      <p className="text-[8px] text-emerald-600/70 mt-1 ml-6 font-bold">Marque apenas após os cursos, quando for recebido no rol.</p>
    </div>
  )}
  <CourseCheckCompact label="ECC - CASAIS COM CRISTO" checked={memberForm.ecc} onChange={val => setMemberForm({ ...memberForm, ecc: val })} dark={darkMode} />
                      <CourseCheckCompact label="BAT - MEMBROS PARA CLASSE DO BATISMO" checked={memberForm.bat} onChange={val => setMemberForm({ ...memberForm, bat: val })} dark={darkMode} />
                      <CourseCheckCompact label="FCC - FREQUENTE CULTOS/CÉLULAS" checked={memberForm.integracao} onChange={val => setMemberForm({ ...memberForm, integracao: val })} dark={darkMode} />
                      <CourseCheckCompact label="CON - CONSOLIDAÇÃO PENDENTE" checked={memberForm.con} onChange={val => setMemberForm({ ...memberForm, con: val })} dark={darkMode} />
                      <CourseCheckCompact label="VS - VISITANTE DA SEMANA" checked={memberForm.outros} onChange={val => setMemberForm({ ...memberForm, outros: val })} dark={darkMode} />
                      <CourseCheckCompact label="TMC - MEMBRO COMPROMETIDO" checked={memberForm.maturidade} onChange={val => setMemberForm({ ...memberForm, maturidade: val })} dark={darkMode} />
                      <CourseCheckCompact label="MSD - SEM DISCIPULADOR" checked={memberForm.ctl} onChange={val => setMemberForm({ ...memberForm, ctl: val })} dark={darkMode} />
                      <CourseCheckCompact label="PL - POTENCIAL LÍDER" checked={memberForm.pl} onChange={val => setMemberForm({ ...memberForm, pl: val })} dark={darkMode} />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="p-6 border-t border-white/5 flex gap-4 shrink-0 bg-inherit rounded-b-2xl">
              <button onClick={() => setShowMemberForm(false)} className="flex-1 py-4 text-slate-500 font-black uppercase text-[10px] hover:bg-white/5 rounded-xl transition-all">Cancelar</button>
              <button onClick={addMember} className="flex-[2] bg-blue-600 hover:bg-blue-500 text-white py-4 rounded-xl font-black text-sm uppercase shadow-lg shadow-blue-600/20 active:scale-95 transition-all">Salvar {activeCell?.id ? 'na Célula' : ''}</button>
            </div>
          </div>
        </div>
      )}

      {showCellForm && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-[100] flex items-center justify-center p-2 sm:p-4 overflow-hidden">
          <div className={`${darkMode ? 'bg-[#0f172a]' : 'bg-white'} w-full max-w-xl max-h-[95vh] rounded-2xl border ${t.border} shadow-2xl flex flex-col relative`}>
            {/* Header */}
            <div className="p-6 border-b border-white/5 flex justify-between items-center shrink-0">
              <h2 className="text-2xl sm:text-3xl font-black italic uppercase tracking-tighter">{editingCellId ? 'Editar' : 'Nova'} Célula</h2>
              <button onClick={() => { setShowCellForm(false); setEditingCellId(null); setCellForm({ name: '', sector_id: '', leader: '', leader_phone: '', cep: '', address: '', number: '', neighborhood: '', city: '', day_of_week: 'quarta', meeting_time: '19:30', login_email: '', login_password: '' }); }} className="p-2 text-slate-500 hover:text-white rounded-full transition-all"><X size={24} /></button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4 custom-scrollbar-fine text-left">
              <InputCompact label="NOME DA CÉLULA" value={cellForm.name} onChange={val => setCellForm({ ...cellForm, name: val })} dark={darkMode} />
              <div className={`${darkMode ? 'bg-white/5' : 'bg-slate-50'} p-3 rounded-xl border ${t.border}`}><p className="text-[8px] font-black text-slate-500 uppercase mb-2">SETOR</p><select value={cellForm.sector_id} onChange={e => setCellForm({ ...cellForm, sector_id: e.target.value })} className={`w-full bg-transparent font-black text-sm outline-none ${darkMode ? '[&>option]:bg-slate-900 [&>option]:text-white' : '[&>option]:bg-white [&>option]:text-slate-900'}`}><option value="">Selecionar...</option>{sectors.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
              <InputCompact label="LÍDER" value={cellForm.leader} onChange={val => setCellForm({ ...cellForm, leader: val })} dark={darkMode} />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className={`${darkMode ? 'bg-white/5' : 'bg-slate-50'} p-3 rounded-xl border ${t.border}`}><p className="text-[8px] font-black text-slate-500 uppercase mb-2">DIA DA SEMANA</p><select value={cellForm.day_of_week} onChange={e => setCellForm({ ...cellForm, day_of_week: e.target.value })} className={`w-full bg-transparent font-black text-sm outline-none ${darkMode ? '[&>option]:bg-slate-900 [&>option]:text-white' : '[&>option]:bg-white [&>option]:text-slate-900'}`}><option value="segunda">Segunda</option><option value="terça">Terça</option><option value="quarta">Quarta</option><option value="quinta">Quinta</option><option value="sexta">Sexta</option><option value="sábado">Sábado</option><option value="domingo">Domingo</option></select></div>
                <InputCompact label="HORÁRIO" value={cellForm.meeting_time} onChange={val => setCellForm({ ...cellForm, meeting_time: val })} dark={darkMode} />
              </div>
              <div className="relative"><InputCompact label="CEP LOCAL" value={cellForm.cep} onChange={val => { setCellForm({ ...cellForm, cep: val }); handleCepSearch(val, 'cell'); }} dark={darkMode} />{searchingCep && <Loader2 className="absolute right-3 top-7 text-blue-500 animate-spin" size={14} />}</div>
              <InputCompact label="ENDEREÇO" value={cellForm.address} onChange={val => setCellForm({ ...cellForm, address: val })} dark={darkMode} />
              <div className="grid grid-cols-2 gap-4">
                <InputCompact label="NÂº" value={cellForm.number} onChange={val => setCellForm({ ...cellForm, number: val })} dark={darkMode} />
                <InputCompact label="BAIRRO" value={cellForm.neighborhood} onChange={val => setCellForm({ ...cellForm, neighborhood: val })} dark={darkMode} />
              </div>

            </div>

            {/* Footer */}
            <div className="p-6 border-t border-white/5 flex gap-4 shrink-0 bg-inherit rounded-b-2xl">
              <button onClick={() => setShowCellForm(false)} className="flex-1 py-4 text-slate-500 font-black uppercase text-xs hover:bg-white/5 rounded-xl transition-all">Cancelar</button>
              <button onClick={addCell} className="flex-1 bg-indigo-600 hover:bg-indigo-500 text-white py-4 rounded-xl font-black text-sm uppercase italic transition-all shadow-lg shadow-indigo-600/20 active:scale-95">Salvar Célula</button>
            </div>
          </div>
        </div>
      )}

      {showBranchForm && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-[100] flex items-center justify-center p-2 sm:p-4 overflow-hidden">
          <div className={`${darkMode ? 'bg-[#0f172a]' : 'bg-white'} w-full max-w-md rounded-2xl border ${t.border} shadow-2xl flex flex-col relative text-left`}>
            <div className="p-6 border-b border-white/5 flex justify-between items-center shrink-0">
              <h2 className="text-2xl sm:text-3xl font-black italic uppercase tracking-tighter">Nova Filial</h2>
              <button onClick={() => { setShowBranchForm(false); setBranchForm({ name: '', pastor_email: '' }); }} className="p-2 text-slate-500 hover:text-white rounded-full transition-all"><X size={24} /></button>
            </div>
            <div className="p-6 space-y-4">
              <InputCompact label="NOME DA FILIAL (EX: LEME)" value={branchForm.name} onChange={val => setBranchForm({ ...branchForm, name: val })} dark={darkMode} />
              <InputCompact label="E-MAIL DO PASTOR (LOGIN)" value={branchForm.pastor_email} onChange={val => setBranchForm({ ...branchForm, pastor_email: val })} dark={darkMode} type="email" autoCapitalize="none" />
              <div className="mt-4 p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-xl">
                <p className="text-[10px] text-emerald-500 font-bold leading-relaxed">
                  Ao criar, o pastor logado com este e-mail será forçado para o painel desta filial. O sistema usará o prefixo <strong>[{branchForm.name ? branchForm.name.toUpperCase() : 'FILIAL'}]</strong> para filtrar setores e células.
                </p>
              </div>
            </div>
            <div className="p-6 border-t border-white/5 flex gap-4 shrink-0 bg-inherit rounded-b-2xl">
              <button onClick={() => setShowBranchForm(false)} className="flex-1 py-4 text-slate-500 font-black uppercase text-xs hover:bg-white/5 rounded-xl transition-all">Cancelar</button>
              <button onClick={addBranch} className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white py-4 rounded-xl font-black text-sm uppercase italic transition-all shadow-lg active:scale-95">Criar Filial</button>
            </div>
          </div>
        </div>
      )}

      {showSectorForm && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-[100] flex items-center justify-center p-2 sm:p-4 overflow-hidden">
          <div className={`${darkMode ? 'bg-[#0f172a]' : 'bg-white'} w-full max-w-md rounded-2xl border ${t.border} shadow-2xl flex flex-col relative`}>
            <div className="p-6 border-b border-white/5 flex justify-between items-center">
              <h2 className="text-xl font-black italic uppercase tracking-tighter text-blue-500">{editingSectorId ? 'Editar Setor' : 'Novo Setor'}</h2>
              <button onClick={() => { setShowSectorForm(false); setEditingSectorId(null); setSectorForm({ name: '', login_email: '', login_password: '' }); }} className="p-2 text-slate-500 hover:text-white rounded-full transition-all"><X size={24} /></button>
            </div>
            <div className="p-6 space-y-4">
              <InputCompact label="NOME DO SETOR" value={sectorForm.name} onChange={val => setSectorForm({ ...sectorForm, name: val })} dark={darkMode} />
              
              <div className="pt-4 border-t border-white/5 space-y-4 mt-4">
                <p className="text-[10px] font-black uppercase tracking-widest text-emerald-500">Acesso do Líder de Setor</p>
                <p className="text-[10px] text-slate-500">Defina o e-mail e senha para que o líder deste setor possa logar e visualizar todas as suas células.</p>
                <InputCompact label="E-MAIL DE ACESSO (OPCIONAL)" value={sectorForm.login_email} onChange={val => setSectorForm({ ...sectorForm, login_email: val })} dark={darkMode} type="email" autoCapitalize="off" />
                <InputCompact label="SENHA DE ACESSO (OPCIONAL)" value={sectorForm.login_password} onChange={val => setSectorForm({ ...sectorForm, login_password: val })} dark={darkMode} type="text" autoCapitalize="off" />
                
                {editingSectorId && (
                  <button type="button" onClick={() => {
                    const link = `${window.location.origin}${window.location.pathname}?sectorLogin=true${currentBranch ? '&branch=' + currentBranch.toLowerCase() : ''}`;
                    safeCopyToClipboard(link);
                    alert('Link de acesso copiado!\nO líder de setor deve usar o e-mail e senha configurados acima para entrar.');
                  }} className="w-full mt-4 bg-emerald-600/10 text-emerald-500 hover:bg-emerald-600 hover:text-white py-3 rounded-xl text-xs font-black uppercase tracking-widest transition-all flex items-center justify-center gap-2">
                    <Copy size={16} /> Copiar Link de Acesso
                  </button>
                )}
              </div>
            </div>
            <div className="p-6 border-t border-white/5 flex gap-4 shrink-0 bg-inherit rounded-b-2xl">
              <button onClick={() => { setShowSectorForm(false); setEditingSectorId(null); setSectorForm({ name: '', login_email: '', login_password: '' }); }} className="flex-1 py-4 text-slate-500 font-black uppercase text-xs hover:bg-white/5 rounded-xl transition-all">Cancelar</button>
              <button onClick={addSector} className="flex-1 bg-slate-700 hover:bg-slate-600 text-white py-4 rounded-xl font-black text-sm uppercase italic transition-all shadow-lg active:scale-95">{editingSectorId ? 'Salvar Setor' : 'Criar Setor'}</button>
            </div>
          </div>
        </div>
      )}

      {showReportForm && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-[100] flex items-center justify-center p-2 sm:p-4 overflow-hidden">
          <div className={`${darkMode ? 'bg-[#0f172a]' : 'bg-white'} w-full max-w-md max-h-[95vh] rounded-2xl border ${t.border} shadow-2xl flex flex-col relative text-left`}>
            {/* Header */}
            <div className="p-6 border-b border-white/5 flex justify-between items-center shrink-0">
              <h2 className="text-2xl sm:text-3xl font-black italic uppercase tracking-tighter">Relatório</h2>
              <button onClick={() => setShowReportForm(false)} className="p-2 text-slate-500 hover:text-white rounded-full transition-all"><X size={24} /></button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4 custom-scrollbar-fine">
              <div className={`${darkMode ? 'bg-white/5' : 'bg-slate-50'} p-3 rounded-xl border ${t.border} transition-all`}>
                <p className="text-[7px] font-black text-slate-500 uppercase tracking-widest mb-1">DATA (DD/MM/AAAA)</p>
                <input
                  type="text"
                  placeholder="00/00/0000"
                  value={reportForm.date.split('-').reverse().join('/')}
                  onChange={e => {
                    const val = e.target.value;
                    if (val.length === 10) {
                      const parts = val.split('/');
                      if (parts.length === 3) {
                        setReportForm({ ...reportForm, date: `${parts[2]}-${parts[1]}-${parts[0]}` });
                      }
                    } else {
                      const parts = val.split('/');
                      if (parts.length === 3 && parts[2].length === 4) {
                        setReportForm({ ...reportForm, date: `${parts[2]}-${parts[1]}-${parts[0]}` });
                      }
                    }
                  }}
                  className={`w-full bg-transparent ${darkMode ? 'text-white' : 'text-slate-900'} font-black text-sm outline-none italic uppercase`}
                />
              </div>
              <div className="space-y-4">
                <div className="p-4 bg-blue-600/5 rounded-2xl border border-blue-500/10">
                  <p className="text-[9px] font-black uppercase text-blue-500 mb-3 tracking-[0.2em]">Culto da Manhã</p>
                  <div className="grid grid-cols-3 gap-2">
                    <InputCompact label="PESSOAS" value={reportForm.morning_people} onChange={val => setReportForm({ ...reportForm, morning_people: val })} dark={darkMode} />
                    <InputCompact label="VISIT." value={reportForm.morning_visitors} onChange={val => setReportForm({ ...reportForm, morning_visitors: val })} dark={darkMode} />
                    <InputCompact label="CRIAN." value={reportForm.morning_kids} onChange={val => setReportForm({ ...reportForm, morning_kids: val })} dark={darkMode} />
                  </div>
                </div>

                <div className="p-4 bg-purple-600/5 rounded-2xl border border-purple-500/10">
                  <p className="text-[9px] font-black uppercase text-purple-500 mb-3 tracking-[0.2em]">Culto da Noite</p>
                  <div className="grid grid-cols-3 gap-2">
                    <InputCompact label="PESSOAS" value={reportForm.night_people} onChange={val => setReportForm({ ...reportForm, night_people: val })} dark={darkMode} />
                    <InputCompact label="VISIT." value={reportForm.night_visitors} onChange={val => setReportForm({ ...reportForm, night_visitors: val })} dark={darkMode} />
                    <InputCompact label="CRIAN." value={reportForm.night_kids} onChange={val => setReportForm({ ...reportForm, night_kids: val })} dark={darkMode} />
                  </div>
                </div>
              </div>
              <div className={`${darkMode ? 'bg-white/5' : 'bg-slate-50'} p-3 rounded-xl border ${t.border}`}>
                <p className="text-[7px] font-black text-slate-500 uppercase tracking-widest mb-1">OBSERVAÇÕES</p>
                <textarea value={reportForm.notes} onChange={e => setReportForm({ ...reportForm, notes: e.target.value })} className="w-full bg-transparent font-bold text-xs outline-none h-20 resize-none" />
              </div>
            </div>

            {/* Footer */}
            <div className="p-6 border-t border-white/5 shrink-0 bg-inherit rounded-b-2xl">
              <button onClick={addReport} className="w-full bg-emerald-600 hover:bg-emerald-500 text-white py-4 rounded-xl font-black text-sm uppercase shadow-lg shadow-emerald-900/20 active:scale-95 transition-all">Gravar Relatório</button>
            </div>
          </div>
        </div>
      )}

      {isChangingPassword && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <form onSubmit={handleChangePassword} className={`${darkMode ? 'bg-[#0f172a]' : 'bg-white'} w-full max-w-md rounded-2xl p-8 border ${t.border} shadow-2xl relative text-left`}>
            <button type="button" onClick={() => setIsChangingPassword(false)} className="absolute top-4 right-4 p-2 text-slate-500 hover:text-white rounded-full transition-all"><X size={24} /></button>
            <h2 className="text-3xl font-black mb-8 italic uppercase tracking-tighter">Mudar Senha</h2>
            <div className="space-y-4">
              <InputCompact label="NOVA SENHA" value={authForm.newPassword} onChange={val => setAuthForm({ ...authForm, newPassword: val })} dark={darkMode} />
            </div>
            <button type="submit" className="w-full bg-blue-600 text-white py-4 rounded-xl font-black text-xs uppercase mt-6">Confirmar Nova Senha</button>
          </form>
        </div>
      )}

      {showLeaderConfig && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-[110] flex items-center justify-center p-4 overflow-hidden">
          <form onSubmit={saveLeaderConfig} className={`${darkMode ? 'bg-[#0f172a]' : 'bg-white'} w-full max-w-md rounded-2xl border ${t.border} shadow-2xl flex flex-col relative text-left`}>
            <div className="p-6 border-b border-white/5 flex justify-between items-center">
              <h2 className="text-xl font-black italic uppercase tracking-tighter text-blue-500">
                {activeCell ? `Configurar Acesso: ${activeCell.name}` : 'Configurar Meu Acesso'}
              </h2>
              <button type="button" onClick={() => setShowLeaderConfig(false)} className="p-2 text-slate-500 hover:text-white rounded-full transition-all"><X size={20}/></button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-[10px] text-slate-500 font-bold uppercase leading-relaxed">Defina o e-mail e a senha que você usará para acessar o painel da sua célula sem precisar de links.</p>
              <InputCompact label="E-MAIL DE ACESSO" value={leaderConfigForm.email} onChange={val => setLeaderConfigForm({...leaderConfigForm, email: val})} dark={darkMode} />
              <InputCompact label="SENHA DE ACESSO" value={leaderConfigForm.password} onChange={val => setLeaderConfigForm({...leaderConfigForm, password: val})} dark={darkMode} />
              
              {!searchParams.get('role') && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4 pt-4 border-t border-white/5">
                  <div className={`${darkMode ? 'bg-white/5' : 'bg-slate-50'} p-3 rounded-xl border ${t.border}`}>
                    <p className="text-[7px] font-black text-slate-500 uppercase tracking-widest mb-1">Dia da Reunião</p>
                    <select 
                      value={leaderConfigForm.day_of_week} 
                      onChange={e => setLeaderConfigForm({...leaderConfigForm, day_of_week: e.target.value})} 
                      className="w-full bg-transparent font-black text-sm outline-none text-white italic"
                    >
                      <option value="segunda" className="bg-slate-900">Segunda</option>
                      <option value="terça" className="bg-slate-900">Terça</option>
                      <option value="quarta" className="bg-slate-900">Quarta</option>
                      <option value="quinta" className="bg-slate-900">Quinta</option>
                      <option value="sexta" className="bg-slate-900">Sexta</option>
                      <option value="sábado" className="bg-slate-900">Sábado</option>
                      <option value="domingo" className="bg-slate-900">Domingo</option>
                    </select>
                  </div>
                  <InputCompact label="Horário" value={leaderConfigForm.meeting_time} onChange={val => setLeaderConfigForm({...leaderConfigForm, meeting_time: val})} dark={darkMode} />
                </div>
              )}
            </div>
            <div className="p-6 border-t border-white/5 flex gap-3">
              <button type="button" onClick={() => setShowLeaderConfig(false)} className="flex-1 py-3 text-slate-500 font-black uppercase text-[10px] hover:bg-white/5 rounded-xl transition-all">Cancelar</button>
              <button type="submit" className="flex-[2] bg-blue-600 hover:bg-blue-500 text-white py-3 rounded-xl font-black text-xs uppercase shadow-lg shadow-blue-600/20 transition-all">Salvar Acesso</button>
            </div>
          </form>
        </div>
      )}

      {/* Modal de Lançamento Rápido de Cultos */}
      {showQuickEntry && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 backdrop-blur-md bg-black/60">
          <div className={`${darkMode ? 'bg-[#0f172a] border-white/10' : 'bg-white border-slate-200'} w-full max-w-md rounded-[2.5rem] border shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200`}>
            <header className="p-8 border-b border-white/5 flex justify-between items-center bg-gradient-to-r from-blue-600/10 to-transparent text-left">
              <div>
                <h3 className="text-2xl font-black italic uppercase tracking-tighter">Lançamento Rápido</h3>
                <p className="text-[9px] text-blue-500 font-black uppercase tracking-widest mt-1">Contagem Direta de Culto</p>
              </div>
              <button onClick={() => setShowQuickEntry(false)} className="p-2 hover:bg-white/5 rounded-full text-slate-500 transition-all"><X size={24} /></button>
            </header>
            
            <div className="p-8 space-y-6 text-left">
              <InputCompact type="date" label="Data do Culto" value={quickEntryForm.date} onChange={val => setQuickEntryForm({...quickEntryForm, date: val})} dark={darkMode} />
              
              <div className="grid grid-cols-3 gap-3">
                {['manha', 'noite', 'sabado'].map(type => (
                  <button
                    key={type}
                    onClick={() => setQuickEntryForm({...quickEntryForm, type})}
                    className={`py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest transition-all border ${quickEntryForm.type === type ? 'bg-blue-600 text-white border-blue-500 shadow-xl shadow-blue-600/20 scale-105' : 'bg-white/5 text-slate-500 border-white/5 hover:bg-white/10'}`}
                  >
                    {type === 'manha' ? 'Manhã' : type === 'noite' ? 'Noite' : 'Sábado'}
                  </button>
                ))}
              </div>

              <div className="pt-6 border-t border-white/5 space-y-6">
                <InputCompact label="Total de Pessoas" value={quickEntryForm.total} onChange={val => setQuickEntryForm({...quickEntryForm, total: val})} dark={darkMode} placeholder="Ex: 150" />
                <div className="grid grid-cols-2 gap-4">
                  <InputCompact label="Visitantes" value={quickEntryForm.visitors} onChange={val => setQuickEntryForm({...quickEntryForm, visitors: val})} dark={darkMode} />
                  <InputCompact label="Crianças" value={quickEntryForm.kids} onChange={val => setQuickEntryForm({...quickEntryForm, kids: val})} dark={darkMode} />
                </div>
                <InputCompact label="Observação / Data Especial" value={quickEntryForm.notes} onChange={val => setQuickEntryForm({...quickEntryForm, notes: val})} dark={darkMode} placeholder="Ex: Santa Ceia, Aniversário da Igreja, Missões..." />
              </div>
            </div>

            <div className="p-8 border-t border-white/5 flex gap-4">
              <button onClick={() => setShowQuickEntry(false)} className="flex-1 py-4 text-slate-500 font-black uppercase text-[10px] tracking-widest hover:bg-white/5 rounded-2xl transition-all">Cancelar</button>
              <button onClick={saveQuickEntry} className="flex-[2] py-4 bg-blue-600 text-white font-black uppercase text-[11px] tracking-widest rounded-2xl shadow-xl shadow-blue-600/20 hover:scale-105 active:scale-95 transition-all">Salvar Contagem</button>
            </div>
          </div>
        </div>
      )}

      {showVisitorModal && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-[100] flex items-center justify-center p-2 sm:p-4 overflow-hidden">
          <form onSubmit={addVisitor} className={`${darkMode ? 'bg-[#0f172a]' : 'bg-white'} w-full max-w-2xl max-h-[95vh] rounded-2xl border ${t.border} shadow-2xl flex flex-col relative text-left`}>
            {/* Header */}
            <div className="p-6 border-b border-white/5 flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 sm:w-12 sm:h-12 bg-blue-600 rounded-2xl flex items-center justify-center text-white shadow-lg"><Star size={20}/></div>
                <h2 className="text-2xl sm:text-3xl font-black italic uppercase tracking-tighter">Ficha de Visitante</h2>
              </div>
              <button type="button" onClick={() => setShowVisitorModal(false)} className="p-2 text-slate-500 hover:text-white rounded-full transition-all"><X size={24}/></button>
            </div>
            
            {/* Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6 custom-scrollbar-fine">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-4">
                  <p className="text-[10px] font-black uppercase text-blue-500 tracking-[0.2em] mb-2">Dados Pessoais</p>
                  <InputCompact label="NOME COMPLETO" value={visitorForm.name} onChange={val => setVisitorForm({...visitorForm, name: val})} dark={darkMode} />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <InputCompact label="TELEFONE" value={visitorForm.phone} onChange={val => setVisitorForm({...visitorForm, phone: val})} dark={darkMode} />
                    <InputCompact label="E-MAIL" value={visitorForm.email} onChange={val => setVisitorForm({...visitorForm, email: val})} dark={darkMode} />
                  </div>
                  <InputCompact label="DISCIPULADOR (SE TIVER)" value={visitorForm.ministerios} onChange={val => setVisitorForm({...visitorForm, ministerios: val})} dark={darkMode} />
                  
                  <div className="pt-2 border-t border-white/5">
                    <p className="text-[9px] font-black uppercase text-pink-500 tracking-[0.2em] mb-2.5">Onde nos visitou?</p>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { id: 'manha', label: 'Culto Manhã', color: 'border-amber-500/30 text-amber-400 bg-amber-500/5' },
                        { id: 'noite', label: 'Culto Noite', color: 'border-purple-500/30 text-purple-400 bg-purple-500/5' },
                        { id: 'sabado', label: 'Culto Sábado', color: 'border-emerald-500/30 text-emerald-400 bg-emerald-500/5' },
                        { id: 'celula', label: 'Célula', color: 'border-blue-500/30 text-blue-400 bg-blue-500/5' }
                      ].map(item => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setVisitorForm({ ...visitorForm, visit_type: item.id })}
                          className={`p-3 rounded-xl border font-black text-[10px] uppercase tracking-widest transition-all flex items-center justify-center gap-2 ${visitorForm.visit_type === item.id ? 'bg-white/10 ring-2 ring-white/20 scale-105 shadow-md' : 'opacity-60 hover:opacity-100'} ${item.color}`}
                        >
                          {visitorForm.visit_type === item.id && <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse shrink-0" />}
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
                  <p className="text-[10px] font-black uppercase text-blue-500 tracking-[0.2em] mb-2">Localização e Célula</p>
                  <div className={`${darkMode ? 'bg-white/5' : 'bg-slate-50'} p-3 rounded-xl border ${t.border}`}>
                    <p className="text-[7px] font-black text-slate-500 uppercase tracking-widest mb-1">CEP (AUTO-PREENCHE)</p>
                    <input 
                      type="text" 
                      maxLength={8}
                      placeholder="Apenas números"
                      value={visitorForm.cep}
                      onChange={e => {
                        const val = e.target.value.replace(/\D/g, '');
                        setVisitorForm({...visitorForm, cep: val});
                        if (val.length === 8) handleVisitorCep(val);
                      }}
                      className={`w-full bg-transparent ${darkMode ? 'text-white' : 'text-slate-900'} font-black text-sm outline-none`}
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="col-span-2"><InputCompact label="ENDEREÇO" value={visitorForm.address} onChange={val => setVisitorForm({...visitorForm, address: val})} dark={darkMode} /></div>
                    <InputCompact label="NÂº" value={visitorForm.number} onChange={val => setVisitorForm({...visitorForm, number: val})} dark={darkMode} />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <InputCompact label="BAIRRO" value={visitorForm.neighborhood} onChange={val => setVisitorForm({...visitorForm, neighborhood: val})} dark={darkMode} />
                    <InputCompact label="CIDADE" value={visitorForm.city} onChange={val => setVisitorForm({...visitorForm, city: val})} dark={darkMode} />
                  </div>

                  {visitorForm.suggested_cell && (
                    <div className="p-4 bg-emerald-600/10 border border-emerald-500/20 rounded-xl animate-in slide-in-from-right-4 duration-500">
                      <div className="flex items-center gap-2 mb-2">
                        <div className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
                        <p className="text-[8px] font-black uppercase text-emerald-500 tracking-widest">Célula Recomendada</p>
                      </div>
                      <p className="text-base font-black italic uppercase text-white leading-tight">{visitorForm.suggested_cell.name}</p>
                      <select 
                        value={visitorForm.suggested_cell.id} 
                        onChange={e => {
                          const cell = cells.find(c => c.id === e.target.value);
                          setVisitorForm({...visitorForm, suggested_cell: cell});
                        }}
                        className="w-full bg-transparent text-[9px] font-black uppercase text-slate-400 mt-2 outline-none cursor-pointer"
                      >
                        {cells.map(c => <option key={c.id} value={c.id} className="bg-slate-900">{c.name} (Líder: {c.leader})</option>)}
                      </select>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="p-6 border-t border-white/5 shrink-0 bg-inherit rounded-b-2xl">
              <button type="submit" className="w-full bg-blue-600 hover:bg-blue-500 text-white py-5 rounded-2xl font-black text-sm uppercase transition-all shadow-xl shadow-blue-900/20 active:scale-95">Salvar e Conectar Visitante</button>
            </div>
          </form>
        </div>
      )}

      <style jsx global>{`
        [data-nextjs-scroll-focus-boundary], 
        #nextjs-dev-overlay,
        .nextjs-static-indicator-container { 
          display: none !important; 
          visibility: hidden !important;
          pointer-events: none !important;
        }

        .custom-scrollbar-fine::-webkit-scrollbar { width: 4px; }
        .custom-scrollbar-fine::-webkit-scrollbar-track { background: rgba(255,255,255,0.02); }
        .custom-scrollbar-fine::-webkit-scrollbar-thumb { background: rgba(59,130,246,0.3); border-radius: 10px; }
        .custom-scrollbar-fine::-webkit-scrollbar-thumb:hover { background: rgba(59,130,246,0.6); }
      `}</style>
    </div>
  );
}

function InputCompact({ label, value, onChange, dark, type = "text", autoCapitalize = "on" }) {
  return (
    <div className={`${dark ? 'bg-white/5' : 'bg-slate-50'} p-3 rounded-xl border ${dark ? 'border-white/10' : 'border-slate-200'} transition-all`}>
      <p className="text-[7px] font-black text-slate-500 uppercase tracking-widest mb-1">{label}</p>
      <input 
        type={type}
        value={value} 
        onChange={e => onChange(e.target.value)} 
        autoCapitalize={autoCapitalize}
        autoCorrect={autoCapitalize === 'off' ? 'off' : 'on'}
        className={`w-full bg-transparent ${dark ? 'text-white' : 'text-slate-900'} font-black text-sm outline-none italic`} 
      />
    </div>
  );
}

function CourseCheckCompact({ label, checked, onChange, dark }) {
  return (
    <button onClick={() => onChange(!checked)} className={`w-full flex items-center gap-3 p-3 rounded-xl border transition-all ${checked ? 'bg-blue-600 border-blue-500 text-white shadow-md' : `${dark ? 'bg-white/5 border-white/5' : 'bg-slate-50 border-slate-100'} text-slate-500`}`}>
      <div className={`w-4 h-4 rounded-full flex items-center justify-center ${checked ? 'bg-white text-blue-600' : 'bg-white/10'}`}>{checked && <Check size={10} />}</div>
      <span className="text-[9px] font-black italic uppercase">{label}</span>
    </button>
  );
}

function StatCard({ label, value, icon, color, dark, highlight, onClick }) {
  const colors = { blue: 'text-blue-500', indigo: 'text-indigo-500', yellow: 'text-yellow-500', purple: 'text-purple-500', emerald: 'text-emerald-500', orange: 'text-orange-500', red: 'text-red-500' };
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag onClick={onClick} className={`${dark ? 'bg-[#0f172a]/40 border-white/5 shadow-xl' : 'bg-white border-slate-100 shadow-sm'} border p-4 rounded-2xl text-left hover:border-blue-500/30 transition-all group ${highlight ? 'ring-2 ring-emerald-500/20' : ''} ${onClick ? 'cursor-pointer active:scale-95' : ''} w-full`}>
      <div className="flex justify-between items-start mb-2"><span className="text-[8px] font-black text-slate-400 uppercase tracking-widest">{label}</span><div className={`${colors[color]} opacity-40 group-hover:opacity-100 transition-all`}>{icon}</div></div>
      <p className={`text-2xl font-black ${dark ? 'text-white' : 'text-slate-900'} italic tracking-tighter`}>{value}</p>
    </Tag>
  );
}

function MenuBtn({ icon, label, active, onClick, open, dark }) {
  return (
    <button type="button" onClick={onClick} className={`w-full flex items-center gap-3 p-3 rounded-xl transition-all ${active ? 'bg-blue-600 text-white shadow-lg' : `${dark ? 'text-slate-400 hover:text-white hover:bg-white/5' : 'text-slate-400 hover:text-slate-900 hover:bg-slate-50'}`}`}>
      <div className={`${active ? 'scale-110' : ''}`}>{icon}</div> {open && <span className="font-bold tracking-tight italic uppercase text-[10px]">{label}</span>}
    </button>
  );
}

function AttendanceReport({ members, cells, getMemberEngagement, darkMode }) {
  const [selectedCell, setSelectedCell] = useState('all');
  
  const t = {
    card: darkMode ? 'bg-[#0f172a]/40 border-white/5' : 'bg-white border-slate-200 shadow-sm',
    text: darkMode ? 'text-white' : 'text-slate-900',
    subText: darkMode ? 'text-slate-500' : 'text-slate-400',
    header: darkMode ? 'bg-white/5' : 'bg-slate-50',
    row: darkMode ? 'hover:bg-white/5' : 'hover:bg-slate-50'
  };

  const filteredMembers = members.filter(m => !m.outros && (selectedCell === 'all' ? true : Number(m.cell_id) === Number(selectedCell)));
  
  return (
    <div className="animate-in fade-in slide-in-from-bottom-4 duration-700">
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 mb-8 text-left">
        <div>
          <h1 className={`text-4xl font-black ${t.text} tracking-tight italic uppercase`}>Relatório de Presença</h1>
          <p className={t.subText}>Auditória detalhada de frequência da semana</p>
        </div>
        <select 
          value={selectedCell} 
          onChange={(e) => setSelectedCell(e.target.value)}
          className="bg-blue-600 text-white border-none p-3 px-6 rounded-2xl font-black text-[10px] uppercase italic outline-none shadow-xl shadow-blue-600/20 cursor-pointer hover:bg-blue-500 transition-all"
        >
          <option value="all" className="bg-slate-900">TODAS AS CÉLULAS</option>
          {cells.map(c => <option key={c.id} value={c.id} className="bg-slate-900">{c.name}</option>)}
        </select>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
        <div className="bg-emerald-500/10 border border-emerald-500/20 p-6 rounded-3xl">
          <p className="text-emerald-600 font-black text-[10px] uppercase mb-1">PRESENÇA TOTAL</p>
          <p className="text-3xl font-black text-emerald-500 italic">{members.filter(m => m.attended_cell && !m.outros).length} <span className="text-sm opacity-50">Membros na Célula</span></p>
        </div>
        <div className="bg-blue-500/10 border border-blue-500/20 p-6 rounded-3xl">
          <p className="text-blue-600 font-black text-[10px] uppercase mb-1">PRESENÇA NO CULTO</p>
          <p className="text-3xl font-black text-blue-500 italic">{members.filter(m => m.attended_cult && !m.outros).length} <span className="text-sm opacity-50">Membros no Culto</span></p>
        </div>
      </div>

      <div className={`${t.card} rounded-3xl overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className={`${t.header} border-b ${darkMode ? 'border-white/5' : 'border-slate-200'}`}>
                <th className={`px-6 py-4 text-[10px] font-black ${t.subText} uppercase tracking-widest`}>Membro / Célula</th>
                <th className={`px-6 py-4 text-[10px] font-black ${t.subText} uppercase tracking-widest text-center`}>Célula</th>
                <th className={`px-6 py-4 text-[10px] font-black ${t.subText} uppercase tracking-widest text-center`}>Culto</th>
                <th className={`px-6 py-4 text-[10px] font-black ${t.subText} uppercase tracking-widest`}>Status</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${darkMode ? 'divide-white/5' : 'divide-slate-100'}`}>
              {filteredMembers.map(m => {
                const { isPresentCell, isPresentCult } = getMemberEngagement(m);
                return (
                <tr key={m.id} className={`${t.row} transition-colors`}>
                  <td className="px-6 py-4">
                    <p className={`font-black ${t.text} text-sm uppercase italic`}>{m.name}</p>
                    <p className={`text-[8px] font-black ${t.subText} uppercase`}>{cells.find(c => Number(c.id) === Number(m.cell_id))?.name || 'Sem Célula'}</p>
                  </td>
                  <td className="px-6 py-4 text-center">
                    {isPresentCell ? 
                      <div className="inline-flex p-1 bg-emerald-500/20 text-emerald-500 rounded-lg"><Check size={16} /></div> : 
                      <div className="inline-flex p-1 bg-red-500/20 text-red-500 rounded-lg"><X size={16} /></div>
                    }
                  </td>
                  <td className="px-6 py-4 text-center">
                    {isPresentCult ? 
                      <div className="inline-flex p-1 bg-emerald-500/20 text-emerald-500 rounded-lg"><Check size={16} /></div> : 
                      <div className="inline-flex p-1 bg-red-500/20 text-red-500 rounded-lg"><X size={16} /></div>
                    }
                  </td>
                  <td className="px-6 py-4">
                    <span className={`text-[8px] font-black uppercase px-2 py-1 rounded-full ${isPresentCell && isPresentCult ? 'bg-emerald-500/20 text-emerald-500' : 'bg-orange-500/20 text-orange-500'}`}>
                      {isPresentCell && isPresentCult ? 'ENGANJADO' : 'PENDENTE'}
                    </span>
                  </td>
                </tr>
              )})}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function CustomTooltip({ active, payload, label, dark }) {
  if (active && payload && payload.length) {
    return (
      <div className={`${dark ? 'bg-slate-900 border-white/10 shadow-2xl' : 'bg-white shadow-xl border-slate-100'} p-4 rounded-2xl border backdrop-blur-md min-w-[140px]`}>
        <p className="text-[9px] font-black mb-3 uppercase tracking-widest text-slate-500 pb-2 border-b border-white/5">{payload[0].payload.fullDate || label}</p>
        <div className="space-y-2">
          {[...payload].sort((a, b) => b.value - a.value).map((p, i) => (
            <div key={i} className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <div className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: p.color || p.fill }} />
                <span className="text-[9px] font-black uppercase text-slate-400">{p.name}</span>
              </div>
              <span className="text-sm font-black italic tracking-tighter" style={{ color: p.color || p.fill }}>{p.value}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }
  return null;
}

function PastoralReport({ members, cells, sectors, attendance, getMemberEngagement, darkMode, selectedSectors, setSelectedSectors }) {
  const t = {
    card: darkMode ? 'bg-[#0f172a]/40 border-white/5' : 'bg-white border-slate-200 shadow-sm',
    text: darkMode ? 'text-white' : 'text-slate-900',
    subText: darkMode ? 'text-slate-500' : 'text-slate-400',
    border: darkMode ? 'border-white/5' : 'border-slate-100',
    tableHead: darkMode ? 'bg-white/5' : 'bg-slate-50',
    hover: darkMode ? 'hover:bg-white/5' : 'hover:bg-slate-50'
  };

  const toggleSector = (id) => {
    setSelectedSectors(prev => 
      prev.includes(id) ? prev.filter(sId => sId !== id) : [...prev, id]
    );
  };

  const filteredCells = cells.filter(c => selectedSectors.length === 0 || selectedSectors.includes(Number(c.sector_id)));
  const filteredCellIds = filteredCells.map(c => c.id);
  const filteredMembers = members.filter(m => filteredCellIds.includes(Number(m.cell_id)));

  const stats = filteredMembers.reduce((acc, m) => {
    const { isPresentCell, isPresentCult } = getMemberEngagement(m);
    if (m.membro_igreja) acc.total++; // Conta apenas membros da igreja
    if (isPresentCell) acc.cellPresent++;
    if (isPresentCult) acc.cultPresent++;
    if (isPresentCell && isPresentCult) acc.both++;
    return acc;
  }, { total: 0, cellPresent: 0, cultPresent: 0, both: 0 });

  const exportExcel = () => {
    const data = filteredMembers.map(m => {
      const { isPresentCell, isPresentCult } = getMemberEngagement(m);
      const cell = cells.find(c => c.id === m.cell_id);
      const sector = sectors.find(s => s.id === Number(cell?.sector_id));
      
      return {
        'NOME': m.name,
        'TELEFONE': m.phone || '',
        'SETOR': sector?.name || 'Sem Setor',
        'CÉLULA': cell?.name || 'Sem Célula',
        'LÍDER': cell?.leader || '',
        'PRESENÇA CÉLULA': isPresentCell ? 'SIM' : 'NÃO',
        'PRESENÇA CULTO': isPresentCult ? 'SIM' : 'NÃO',
        'STATUS': isPresentCell && isPresentCult ? 'ENGAJADO' : (isPresentCell || isPresentCult ? 'PARCIAL' : 'AUSENTE')
      };
    });

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Relatório");
    
    // Auto-size columns
    const max_width = data.reduce((w, r) => Math.max(w, r.NOME.length), 10);
    ws['!cols'] = [{ wch: max_width + 5 }];

    XLSX.writeFile(wb, `RELATORIO_PASTORAL_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700 text-left">
      <header className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className={`text-4xl font-black ${t.text} italic uppercase tracking-tighter`}>Relatório Pastoral</h2>
          <p className={t.subText}>Visão semanal estratégica por setor</p>
        </div>
        <button 
          onClick={exportExcel}
          disabled={filteredMembers.length === 0}
          className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed text-white px-8 py-4 rounded-2xl font-black text-xs uppercase tracking-widest shadow-xl shadow-emerald-900/20 transition-all flex items-center gap-2 group"
        >
          <FileDown size={20} className="group-hover:scale-110 transition-transform" />
          <span>Baixar Excel</span>
        </button>
      </header>

      <div className={`${t.card} p-6 border rounded-3xl`}>
        <h3 className="text-[10px] font-black uppercase text-slate-500 mb-4 tracking-widest">Selecionar Setores</h3>
        <div className="flex flex-wrap gap-3">
          <button 
            onClick={() => setSelectedSectors([])}
            className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase italic transition-all ${selectedSectors.length === 0 ? 'bg-blue-600 text-white shadow-lg' : 'bg-white/5 text-slate-500 border border-white/5'}`}
          >
            Todos os Setores
          </button>
          {sectors.map(s => (
            <button
              key={s.id}
              onClick={() => toggleSector(s.id)}
              className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase italic transition-all ${selectedSectors.includes(s.id) ? 'bg-blue-600 text-white shadow-lg' : 'bg-white/5 text-slate-500 border border-white/5'}`}
            >
              {s.name}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <StatCard label="Total de Membros" value={stats.total} icon={<Users size={16}/>} color="blue" dark={darkMode} />
        <StatCard label="Presença Célula" value={stats.cellPresent} icon={<Home size={16}/>} color="emerald" dark={darkMode} />
        <StatCard label="Presença Culto" value={stats.cultPresent} icon={<Star size={16}/>} color="purple" dark={darkMode} />
        <StatCard label="Engajamento 100%" value={`${Math.round((stats.both / stats.total) * 100 || 0)}%`} icon={<Activity size={16}/>} color="blue" dark={darkMode} />
      </div>

      {/* Resumo por Célula */}
      <div className="space-y-4">
        <h3 className="text-sm font-black italic uppercase tracking-tight text-blue-500">Resumo por Célula</h3>
        <div className={`${t.card} border rounded-3xl overflow-hidden`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className={`${t.tableHead} border-b ${t.border}`}>
                <tr>
                  <th className="px-6 py-4 text-[9px] font-black uppercase tracking-widest">Célula / Líder</th>
                  <th className="px-6 py-4 text-center text-[9px] font-black uppercase tracking-widest">Total</th>
                  <th className="px-6 py-4 text-center text-[9px] font-black uppercase tracking-widest">Célula</th>
                  <th className="px-6 py-4 text-center text-[9px] font-black uppercase tracking-widest">Culto</th>
                  <th className="px-6 py-4 text-right text-[9px] font-black uppercase tracking-widest">Engajamento %</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${t.border}`}>
                {filteredCells.sort((a, b) => a.name.localeCompare(b.name)).map(cell => {
                  const cellMembers = members.filter(m => Number(m.cell_id) === cell.id);
                  const cellStats = cellMembers.reduce((acc, m) => {
                    const { isPresentCell, isPresentCult } = getMemberEngagement(m);
                    acc.total++;
                    if (isPresentCell) acc.cellPresent++;
                    if (isPresentCult) acc.cultPresent++;
                    if (isPresentCell && isPresentCult) acc.both++;
                    return acc;
                  }, { total: 0, cellPresent: 0, cultPresent: 0, both: 0 });

                  const engagementRate = Math.round((cellStats.both / cellStats.total) * 100 || 0);

                  let lastUpdateDate = null;
                  attendance.forEach(a => {
                    if (String(a.cell_id) === String(cell.id)) {
                      if (!lastUpdateDate || a.date > lastUpdateDate) {
                        lastUpdateDate = a.date;
                      }
                    }
                  });

                  const getSundayStr = (offsetDays = 0) => {
                    const d = new Date();
                    d.setDate(d.getDate() - d.getDay() + offsetDays);
                    const y = d.getFullYear();
                    const m = String(d.getMonth() + 1).padStart(2, '0');
                    const day = String(d.getDate()).padStart(2, '0');
                    return `${y}-${m}-${day}`;
                  };

                  const currentSunday = getSundayStr(0);
                  const previousSunday = getSundayStr(-7);

                  let statusColor = "bg-red-500/10 text-red-400 border-red-500/20";
                  let dotColor = "bg-red-500";
                  let badgeText = "Desatualizada";

                  if (lastUpdateDate >= currentSunday) {
                    statusColor = "bg-emerald-500/10 text-emerald-400 border-emerald-500/20";
                    dotColor = "bg-emerald-500";
                    badgeText = "Atualizada";
                  } else if (lastUpdateDate >= previousSunday) {
                    statusColor = "bg-amber-500/10 text-amber-400 border-amber-500/20";
                    dotColor = "bg-amber-500";
                    badgeText = "Atenção";
                  } else if (lastUpdateDate) {
                    statusColor = "bg-red-500/10 text-red-400 border-red-500/20";
                    dotColor = "bg-red-500";
                    badgeText = "Desatualizada";
                  } else {
                    statusColor = "bg-slate-500/10 text-slate-400 border-slate-500/20";
                    dotColor = "bg-slate-500";
                    badgeText = "Sem Dados";
                  }

                  const formattedDate = lastUpdateDate ? lastUpdateDate.split('-').reverse().join('/') : '--/--/----';

                  return (
                    <tr key={cell.id} className={t.hover}>
                      <td className="px-6 py-4">
                        <p className="text-sm font-black italic uppercase tracking-tighter">{cell.name}</p>
                        <p className="text-[9px] text-slate-500 font-bold mb-1.5">Líder: {cell.leader}</p>
                        <div className="flex flex-wrap gap-1.5 items-center">
                          <span className={`inline-flex items-center gap-1.5 text-[8px] font-black uppercase px-2 py-0.5 rounded-full border ${statusColor}`}>
                            <span className={`w-1 h-1 rounded-full ${dotColor} ${badgeText === 'Atualizada' ? '' : 'animate-pulse'}`} />
                            {badgeText}: {formattedDate}
                          </span>
                          {members.some(m => m.outros && Number(m.cell_id) === Number(cell.id)) && (
                            <span className="inline-flex items-center gap-1 text-[8px] font-black uppercase px-2 py-0.5 rounded-full border bg-pink-500/10 text-pink-400 border-pink-500/20 animate-pulse">
                              <Star size={8} /> Visitante(s)
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4 text-center font-black text-xs">{cellStats.total}</td>
                      <td className="px-6 py-4 text-center">
                        <span className="text-xs font-black text-emerald-500">{cellStats.cellPresent}</span>
                        <span className="text-[9px] text-slate-500 ml-1">({Math.round((cellStats.cellPresent / cellStats.total) * 100 || 0)}%)</span>
                      </td>
                      <td className="px-6 py-4 text-center">
                        <span className="text-xs font-black text-blue-500">{cellStats.cultPresent}</span>
                        <span className="text-[9px] text-slate-500 ml-1">({Math.round((cellStats.cultPresent / cellStats.total) * 100 || 0)}%)</span>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex flex-col items-end">
                          <span className={`text-xs font-black ${engagementRate > 70 ? 'text-emerald-500' : engagementRate > 40 ? 'text-yellow-500' : 'text-red-500'}`}>
                            {engagementRate}%
                          </span>
                          <div className="w-16 h-1 bg-slate-800 rounded-full mt-1 overflow-hidden">
                            <div className={`h-full ${engagementRate > 70 ? 'bg-emerald-500' : engagementRate > 40 ? 'bg-yellow-500' : 'bg-red-500'}`} style={{ width: `${engagementRate}%` }} />
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

    </div>
  );
}

export default function App() { return <ChurchAppWrapper />; }

