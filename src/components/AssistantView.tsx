import { useState } from 'react';
import { Send, ShieldCheck } from 'lucide-react';
import { buildCompanyAiContext } from '../lib/accountingEngine';
import { getStandardProfile } from '../lib/accountingStandards';
import type { AiMessage, Company, CompanyDataset } from '../types/accounting';

interface AssistantViewProps {
  company: Company;
  dataset: CompanyDataset;
}

export function AssistantView({ company, dataset }: AssistantViewProps) {
  const std = getStandardProfile(company.accountingStandard);
  const starterPrompts = [
    'Prepare a summary of this year’s financial performance.',
    'Which customers have overdue balances?',
    'Show the top five expense accounts and explain any concentration.',
    `Explain our net ${std.taxLabel} position and what we owe to ${std.taxAuthority}.`,
    'What items need attention before closing this accounting period?',
    'Explain our liquidity and debt-to-equity ratios.',
  ];
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const askAssistant = async (questionText: string) => {
    const q = questionText.trim();
    if (!q || loading) return;
    setError(null);
    const userMsg: AiMessage = {
      id: `m_${Date.now()}`,
      role: 'user',
      text: q,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);

    try {
      const context = buildCompanyAiContext(company, dataset);
      const resp = await fetch('/api/ai/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q,
          companyContext: context,
          history: nextHistory.slice(-6).map((m) => ({ role: m.role, text: m.text })),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data?.error || 'Unable to reach accounting assistant.');
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: data.answer,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unexpected assistant error.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <div>
        <h1 className="font-display text-xl font-bold text-slate-900">AI Accounting Assistant</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Read-only advisory analysis over {company.name}’s authorized {std.shortName} financial records.
        </p>
      </div>

      <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
        <ShieldCheck className="w-4 h-4 text-[#1F4E78] shrink-0 mt-0.5" />
        <span>
          Suggestions are strictly advisory and never alter posted accounting records. Verify recommendations before creating or approving journal entries.
        </span>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl flex flex-col min-h-[480px]">
        <div className="flex-1 p-5 space-y-4 overflow-y-auto max-h-[520px]">
          {messages.length === 0 && (
            <div className="py-6">
              <div className="text-sm font-medium text-slate-900 mb-3">Ask about your financial data</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {starterPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => askAssistant(prompt)}
                    className="text-left text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 hover:bg-slate-100 hover:border-slate-300 transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m) => (
            <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                  m.role === 'user'
                    ? 'bg-[#0F2942] text-white'
                    : 'bg-slate-50 border border-slate-200 text-slate-800'
                }`}
              >
                {m.text}
                <div className={`text-[10px] mt-1.5 ${m.role === 'user' ? 'text-slate-300' : 'text-slate-400'}`}>
                  {m.role === 'assistant' ? 'Advisory · ' : ''}{m.timestamp}
                </div>
              </div>
            </div>
          ))}

          {loading && (
            <div className="text-xs text-slate-500 px-2">Analyzing authorized ledger snapshot...</div>
          )}
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
              {error}
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            askAssistant(input);
          }}
          className="p-3 border-t border-slate-200 flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask a question about balances, ${std.taxLabel}, overdue invoices, or ${std.shortName} postings...`}
            className="flex-1 rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#1F4E78] focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163A5C] disabled:opacity-50 cursor-pointer shrink-0"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Ask</span>
          </button>
        </form>
      </div>
    </div>
  );
}
