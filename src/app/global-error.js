'use client';

import React from 'react';

export default function GlobalError({ error, reset }) {
  const handleClearAndReload = () => {
    try {
      window.localStorage.removeItem('ibm_up_leader_cell');
      window.localStorage.removeItem('ibm_up_sector');
      window.localStorage.removeItem('ibm_up_dark_mode');
    } catch {
      // Ignora erro caso localStorage esteja bloqueado
    }
    window.location.href = '/';
  };

  return (
    <html lang="pt-BR" translate="no">
      <body style={{ margin: 0, minHeight: '100vh', backgroundColor: '#020617', color: '#f8fafc', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1.5rem', fontFamily: 'system-ui, -apple-system, sans-serif' }}>
        <div style={{ width: '100%', maxWidth: '420px', backgroundColor: '#0f172a', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '1.5rem', padding: '2rem', textAlign: 'center' }}>
          <h1 style={{ fontSize: '1.5rem', fontWeight: 900, marginBottom: '0.75rem' }}>IBM-UP</h1>
          <p style={{ fontSize: '0.9rem', color: '#cbd5e1', marginBottom: '1rem', lineHeight: 1.5 }}>
            Não foi possível carregar o aplicativo neste navegador.
          </p>
          {error?.message && (
            <p style={{ fontSize: '0.75rem', color: '#94a3b8', backgroundColor: 'rgba(255,255,255,0.05)', padding: '0.75rem', borderRadius: '0.75rem', marginBottom: '1.25rem', wordBreak: 'break-word' }}>
              {error.message}
            </p>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <button
              type="button"
              onClick={() => reset?.()}
              style={{ width: '100%', backgroundColor: '#2563eb', color: '#ffffff', border: 'none', borderRadius: '0.75rem', padding: '0.9rem 1rem', fontWeight: 700, cursor: 'pointer', fontSize: '0.85rem' }}
            >
              Tentar Novamente
            </button>
            <button
              type="button"
              onClick={handleClearAndReload}
              style={{ width: '100%', backgroundColor: 'rgba(255,255,255,0.08)', color: '#e2e8f0', border: '1px solid rgba(255,255,255,0.12)', borderRadius: '0.75rem', padding: '0.9rem 1rem', fontWeight: 700, cursor: 'pointer', fontSize: '0.85rem' }}
            >
              Limpar Dados Locais e Recarregar
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
