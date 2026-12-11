import { useCallback, useEffect, useState } from 'react';
import { chaoxingImportHtm, readTextFile, selectChaoxingFile } from '../../../api';
import type { ChaoxingImportStats } from '../../../api';

type ImportStatus = 'idle' | 'reading' | 'importing' | 'success' | 'error';

interface SelectedFile {
  name: string;
  path: string;
}

export const useChaoxingImport = () => {
  const [bankName, setBankName] = useState('');
  const [category, setCategory] = useState({ subject: '', chapter: '' });
  const [workFile, setWorkFile] = useState<SelectedFile | null>(null);
  const [ansFile, setAnsFile] = useState<SelectedFile | null>(null);
  const [status, setStatus] = useState<ImportStatus>('idle');
  const [errorMessage, setErrorMessage] = useState('');
  const [result, setResult] = useState<ChaoxingImportStats | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // 默认题库名：取作答页文件名去扩展名
    if (workFile && !bankName) {
      const base = workFile.name.replace(/\.(htm|html)$/i, '');
      setBankName(base);
    }
  }, [workFile, bankName]);

  const pickFile = useCallback(async (): Promise<SelectedFile | null> => {
    const selected = await selectChaoxingFile();
    if (selected.success && selected.filePath) {
      const name = selected.filePath.split(/[/\\]/).pop() || selected.filePath;
      return { name, path: selected.filePath };
    }
    return null;
  }, []);

  const handleSelectWorkFile = useCallback(async () => {
    setErrorMessage('');
    try {
      const file = await pickFile();
      if (file && !/\.html?$/i.test(file.name)) {
        setErrorMessage('作答页请选择 .htm 或 .html 文件');
      } else if (file) {
        setWorkFile(file);
        setStatus('idle');
        setResult(null);
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : '选择文件失败');
    }
  }, [pickFile]);

  const handleSelectAnsFile = useCallback(async () => {
    setErrorMessage('');
    try {
      const file = await pickFile();
      if (file) {
        setAnsFile(file);
        setResult(null);
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : '选择答案文件失败');
    }
  }, [pickFile]);

  const clearAnsFile = useCallback(() => setAnsFile(null), []);

  const handleImport = useCallback(async () => {
    if (!workFile) {
      setErrorMessage('请先选择作答页文件');
      return;
    }
    if (!bankName.trim()) {
      setErrorMessage('请填写题库名称');
      return;
    }
    setErrorMessage('');
    setBusy(true);
    setStatus('reading');
    try {
      const workHtml = await readTextFile(workFile.path);
      let ansHtml: string | undefined;
      if (ansFile) {
        ansHtml = await readTextFile(ansFile.path);
      }
      setStatus('importing');
      const subject = category.subject.trim();
      const stats = await chaoxingImportHtm(bankName.trim(), workHtml, ansHtml, {
        subject,
        chapter: subject ? category.chapter.trim() : '',
      });
      setResult(stats);
      setStatus('success');
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : '导入失败');
      setStatus('error');
    } finally {
      setBusy(false);
    }
  }, [workFile, ansFile, bankName, category]);

  const handleReset = useCallback(() => {
    setWorkFile(null);
    setAnsFile(null);
    setBankName('');
    setCategory({ subject: '', chapter: '' });
    setStatus('idle');
    setResult(null);
    setErrorMessage('');
  }, []);

  return {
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
  };
};
