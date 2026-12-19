import { CheckCircle, FileText, GraduationCap, Upload, X } from 'lucide-react';
import { ActionButton, AlertBanner, EmptyState, PageHeader, SurfaceCard } from '../components/ui';
import BankCategoryFields from '../components/BankCategoryFields';
import { useQuestionBanks } from '../contexts/QuestionBankContext';
import { useChaoxingImport } from '../features/chaoxing-import/hooks/useChaoxingImport';

const ChaoxingImport = () => {
  const { banks } = useQuestionBanks();
  const {
    bankName,
    setBankName,
    category,
    setCategory,
    workFile,
    ansFile,
    status,
    errorMessage,
    result,
    busy,
    handleSelectWorkFile,
    handleSelectAnsFile,
    clearAnsFile,
    handleImport,
    handleReset,
    setErrorMessage,
  } = useChaoxingImport();

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="学习通导入"
        subtitle="支持内嵌图片和同目录配图。请保留网页配套的图片文件夹，或用 SingleFile 保存完整页面。"
      />

      {errorMessage && status !== 'error' && (
        <AlertBanner type="danger" title="操作失败" className="items-center">
          <div className="flex items-center gap-3">
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={() => setErrorMessage('')}
              className="rounded-lg p-1 text-danger transition-colors hover:bg-red-100 dark:hover:bg-red-900/30"
              aria-label="关闭错误提示"
            >
              <X size={16} />
            </button>
          </div>
        </AlertBanner>
      )}

      <SurfaceCard padding="p-6 sm:p-8">
        <div className="space-y-5">
          {/* 作答页 */}
          <div>
            <p className="mb-2 text-sm font-bold text-gray-900 dark:text-gray-100">
              ① 作业作答页（必选）
            </p>
            <button
              type="button"
              onClick={handleSelectWorkFile}
              className="group flex min-h-[120px] w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-blue-200 bg-blue-50/40 p-6 text-center transition-all hover:border-primary hover:bg-blue-50 dark:border-gray-700 dark:bg-gray-700/30 dark:hover:bg-gray-700"
            >
              <Upload size={26} className="mb-2 text-primary" />
              {workFile ? (
                <span className="font-bold text-gray-900 dark:text-gray-100">{workFile.name}</span>
              ) : (
                <span className="text-sm text-gray-400">点击选择 .htm / .html 文件</span>
              )}
            </button>
          </div>

          {/* 答案页 */}
          <div>
            <p className="mb-2 text-sm font-bold text-gray-900 dark:text-gray-100">
              ② 批改页或参考答案 JSON（可选）
            </p>
            <div className="flex items-center gap-3">
              <ActionButton variant="secondary" icon={FileText} onClick={handleSelectAnsFile}>
                {ansFile ? '重新选择答案文件' : '选择答案文件'}
              </ActionButton>
              {ansFile && (
                <span className="flex items-center gap-2 rounded-lg bg-green-50 px-3 py-1.5 text-sm text-green-700 dark:bg-green-900/20 dark:text-green-400">
                  {ansFile.name}
                  <button type="button" onClick={clearAnsFile} aria-label="移除答案页">
                    <X size={14} />
                  </button>
                </span>
              )}
            </div>
          </div>

          {/* 题库名 */}
          <div>
            <p className="mb-2 text-sm font-bold text-gray-900 dark:text-gray-100">③ 题库名称</p>
            <input
              type="text"
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              placeholder="例如：数据科学导论·作业4"
              className="w-full rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm outline-none transition-colors focus:border-primary dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100"
            />
          </div>

          <BankCategoryFields banks={banks} value={category} onChange={setCategory} />

          <ActionButton
            onClick={handleImport}
            disabled={!workFile || busy}
            className="w-full"
            size="lg"
            icon={GraduationCap}
          >
            {busy ? '导入中...' : '开始导入'}
          </ActionButton>

          {status === 'success' && result && (
            <EmptyState
              icon={CheckCircle}
              title="导入完成"
              description={
                <>
                  共入库 {result.parsed} 题，其中带答案 {result.answered} 题
                  {result.pendingAnswer > 0 && (
                    <span className="text-amber-600">，待补答案 {result.pendingAnswer} 题</span>
                  )}
                  （题库 ID：{result.bankId}）
                </>
              }
              action={
                <ActionButton variant="secondary" onClick={handleReset}>
                  继续导入
                </ActionButton>
              }
              className="bg-green-50/60 dark:bg-green-900/10"
            />
          )}

          {status === 'success' && result && result.warnings.length > 0 && (
            <div className="max-h-48 overflow-y-auto rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/40 dark:bg-amber-900/20">
              <h4 className="mb-2 font-bold text-amber-700 dark:text-amber-400">提示</h4>
              <ul className="list-disc space-y-1 pl-4 text-sm text-amber-700 dark:text-amber-400">
                {result.warnings.map((warning, idx) => (
                  <li key={idx}>{warning}</li>
                ))}
              </ul>
            </div>
          )}

          {status === 'error' && (
            <EmptyState
              icon={X}
              title="导入失败"
              description={errorMessage || '未知错误'}
              action={
                <ActionButton variant="secondary" onClick={handleReset}>
                  重新开始
                </ActionButton>
              }
              className="bg-red-50/60 dark:bg-red-900/10"
            />
          )}
        </div>
      </SurfaceCard>

      <p className="px-2 text-xs leading-relaxed text-gray-400">
        使用方法：在学习通作业页面用浏览器 SingleFile 插件「保存到本地」→ 在此导入作答页；
        如教师已公布答案，再导出答案页一并导入。LaTeX 公式会自动还原为可渲染格式。
      </p>
    </div>
  );
};

export default ChaoxingImport;
