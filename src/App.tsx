import React, { Suspense, lazy } from 'react';
import { HashRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { QuestionBankProvider, QuestionProvider } from './contexts';
import Layout from './components/Layout';
import TitleBar from './components/TitleBar';
import ImportCenter, { ImportRedirect } from './pages/ImportCenter';
import { ActionButton, Toaster } from './components/ui';
import {
  completePracticeRestore,
  practiceRestoreKey,
} from './features/settings/completePracticeRestore';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const ManualEntry = lazy(() => import('./pages/ManualEntry'));
const CsvImport = lazy(() => import('./pages/CsvImport'));
const AiImport = lazy(() => import('./pages/AiImport'));
const ChaoxingImport = lazy(() => import('./pages/ChaoxingImport'));
const SupplementAnswers = lazy(() => import('./pages/SupplementAnswers'));
const Practice = lazy(() => import('./pages/Practice'));
const PracticeAnalytics = lazy(() => import('./pages/PracticeAnalytics'));
const PracticeAttempt = lazy(() => import('./pages/PracticeAttempt'));
const PracticeHistory = lazy(() => import('./pages/PracticeHistory'));
const WrongBook = lazy(() => import('./pages/WrongBook'));
const MarkedQuestions = lazy(() => import('./pages/MarkedQuestions'));
const QuestionPreview = lazy(() => import('./pages/QuestionPreview'));
const Settings = lazy(() => import('./pages/Settings'));
const AiChat = lazy(() => import('./pages/AiChat'));

const PageFallback = () => (
  <div className="flex min-h-[320px] items-center justify-center text-sm font-semibold text-gray-400 dark:text-gray-500">
    页面加载中...
  </div>
);

const lazyRoute = (Component: React.ComponentType) => (
  <Suspense fallback={<PageFallback />}>
    <Component />
  </Suspense>
);

function App() {
  const desktop = '__TAURI_INTERNALS__' in window;
  const restore = useQuery({
    queryKey: practiceRestoreKey,
    queryFn: completePracticeRestore,
    enabled: desktop,
    staleTime: Infinity,
    retry: false,
  });
  const starting = desktop && restore.isPending;
  return (
    <div className="flex h-full min-w-0 flex-col overflow-hidden bg-canvas dark:bg-gray-900">
      <Toaster />
      <TitleBar />
      <div className="min-h-0 flex-1 overflow-hidden">
        {restore.isError ? (
          <div className="mx-auto max-w-xl space-y-4 p-8">
            <h1 className="text-lg font-semibold">练习进度恢复尚未完成</h1>
            <p className="text-sm">请重试，将备份中的草稿和答题位置写入本机。</p>
            <ActionButton disabled={restore.isFetching} onClick={() => void restore.refetch()}>
              重试恢复
            </ActionButton>
          </div>
        ) : starting ? (
          <PageFallback />
        ) : (
          <QuestionBankProvider>
            <QuestionProvider>
              <Router>
                <Routes>
                  <Route path="/" element={<Layout />}>
                    <Route index element={<Navigate to="/dashboard" replace />} />
                    <Route path="dashboard" element={lazyRoute(Dashboard)} />
                    <Route path="import" element={<ImportCenter />}>
                      <Route index element={<ImportRedirect to="/import/learning" />} />
                      <Route path="learning" element={lazyRoute(ChaoxingImport)} />
                      <Route path="csv" element={lazyRoute(CsvImport)} />
                      <Route path="structured" element={lazyRoute(AiImport)} />
                      <Route path="manual" element={lazyRoute(ManualEntry)} />
                    </Route>
                    <Route path="manual-entry" element={<ImportRedirect to="/import/manual" />} />
                    <Route path="csv-import" element={<ImportRedirect to="/import/csv" />} />
                    <Route path="ai-import" element={<ImportRedirect to="/import/structured" />} />
                    <Route
                      path="chaoxing-import"
                      element={<ImportRedirect to="/import/learning" />}
                    />
                    <Route
                      path="supplement-answers/:bankId"
                      element={lazyRoute(SupplementAnswers)}
                    />
                    <Route path="practice" element={lazyRoute(Practice)} />
                    <Route path="practice-stats" element={lazyRoute(PracticeAnalytics)} />
                    <Route
                      path="practice-stats/attempt/:sessionId"
                      element={lazyRoute(PracticeAttempt)}
                    />
                    <Route path="practice-history/:bankId" element={lazyRoute(PracticeHistory)} />
                    <Route path="wrong-book" element={lazyRoute(WrongBook)} />
                    <Route path="marked" element={lazyRoute(MarkedQuestions)} />
                    <Route path="question-preview" element={lazyRoute(QuestionPreview)} />
                    <Route path="ai-chat" element={lazyRoute(AiChat)} />
                    <Route path="settings" element={lazyRoute(Settings)} />
                  </Route>
                </Routes>
              </Router>
            </QuestionProvider>
          </QuestionBankProvider>
        )}
      </div>
    </div>
  );
}

export default App;
