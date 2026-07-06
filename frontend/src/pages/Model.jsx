import React, { useEffect, useState, useRef } from "react";
import axios from "axios";
import API_BASE from "../api";
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
  BarElement,
} from "chart.js";
import { Line, Bar } from "react-chartjs-2";
import { Upload, CheckCircle2, CircleDashed, Star } from "lucide-react";

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
  BarElement
);

const fmtNum = (n) => {
  if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
  if (n >= 1e3) return Number(n).toLocaleString();
  return String(n);
};

const Model = () => {
  const [datasetStatus, setDatasetStatus] = useState(null);
  const [allMetrics, setAllMetrics] = useState(null);
  const [productionModel, setProductionModel] = useState(null);
  const [selectedModel, setSelectedModel] = useState(null);
  const [featureImportances, setFeatureImportances] = useState({});

  const [uploadProgress, setUploadProgress] = useState({
    active: false,
    pct: 0,
    text: "",
  });
  const [pipelineRunning, setPipelineRunning] = useState(false);
  const [trainingRunning, setTrainingRunning] = useState(false);
  const [logs, setLogs] = useState([]);

  const fileInputRef = useRef(null);
  const logRef = useRef(null);

  const refreshDatasetStatus = async () => {
    try {
      const res = await axios.get(`${API_BASE}/api/dataset-status`);
      setDatasetStatus(res.data);
      if (res.data.all_model_trained) {
        const metRes = await axios.get(`${API_BASE}/api/all-model-metrics`);
        const prodRes = await axios.get(`${API_BASE}/api/production-model`);
        setAllMetrics(metRes.data);
        setProductionModel(prodRes.data);
        
        if (!selectedModel) {
            setSelectedModel(prodRes.data.model);
        }
      }
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    refreshDatasetStatus();
  }, []);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [logs]);

  // Fetch feature importance when selected model changes
  useEffect(() => {
      if (selectedModel && !featureImportances[selectedModel]) {
          axios.get(`${API_BASE}/api/feature-importance/${selectedModel}`)
          .then(res => {
              setFeatureImportances(prev => ({
                  ...prev,
                  [selectedModel]: res.data
              }));
          })
          .catch(err => console.error("Error fetching feature importance", err));
      }
  }, [selectedModel]);

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".csv")) {
      alert("Please select a .csv file");
      return;
    }

    setUploadProgress({ active: true, pct: 0, text: `Uploading ${file.name}…` });

    const formData = new FormData();
    formData.append("file", file);

    axios.post(`${API_BASE}/api/upload-dataset`, formData, {
        onUploadProgress: (ev) => {
          if (ev.lengthComputable) {
            const pct = Math.round((ev.loaded / ev.total) * 100);
            setUploadProgress((prev) => ({ ...prev, pct, text: `Uploading ${file.name}… ${pct}%` }));
          }
        },
      })
      .then((res) => {
        if (res.data.ok) {
          setUploadProgress({ active: true, pct: 100, text: res.data.message });
          refreshDatasetStatus();
          setAllMetrics(null);
          setProductionModel(null);
        } else {
          setUploadProgress({ active: true, pct: 100, text: `Upload failed: ${res.data.error}` });
        }
      })
      .catch((err) => {
        setUploadProgress({ active: true, pct: 100, text: "Upload failed: network error" });
      });
  };

  const pollJob = (jobId, onDone, onFail) => {
    const interval = setInterval(async () => {
      try {
        const res = await axios.get(`${API_BASE}/api/job-status/${jobId}`);
        const job = res.data;
        if (job.status === "done") {
          clearInterval(interval);
          onDone(job);
        } else if (job.status === "failed") {
          clearInterval(interval);
          onFail(job);
        }
      } catch (err) {
        clearInterval(interval);
        onFail({ stderr: `Lost connection while polling: ${err.message}` });
      }
    }, 1200);
  };

  const runPipeline = async () => {
    setPipelineRunning(true);
    setLogs((prev) => [...prev, "Starting pipeline — cleaning data, computing PDI, building schedule…"]);

    try {
      const res = await axios.post(`${API_BASE}/api/run-pipeline`);
      if (!res.data.ok) {
        setLogs((prev) => [...prev, `Pipeline start failed: ${res.data.error}`]);
        setPipelineRunning(false);
        return;
      }
      pollJob(
        res.data.job_id,
        (job) => {
          setLogs((prev) => [...prev, "Pipeline complete.", ...(job.stdout ? job.stdout.split("\n").slice(-8) : [])]);
          refreshDatasetStatus();
          setPipelineRunning(false);
        },
        (job) => {
          setLogs((prev) => [...prev, `Pipeline failed: ${job.stderr}`]);
          setPipelineRunning(false);
        }
      );
    } catch (err) {
      setLogs((prev) => [...prev, `Could not reach server: ${err.message}`]);
      setPipelineRunning(false);
    }
  };

  const runTrainingAll = async () => {
    setTrainingRunning(true);
    setLogs((prev) => [...prev, "Training all classifiers — this can take a few minutes…"]);

    try {
      const res = await axios.post(`${API_BASE}/api/run-all-training`);
      if (!res.data.ok) {
        setLogs((prev) => [...prev, `Training start failed: ${res.data.error}`]);
        setTrainingRunning(false);
        return;
      }
      pollJob(
        res.data.job_id,
        (job) => {
          setLogs((prev) => [...prev, "Training complete.", ...(job.stdout ? job.stdout.split("\n").slice(-15) : [])]);
          refreshDatasetStatus();
          setTrainingRunning(false);
        },
        (job) => {
          setLogs((prev) => [...prev, `Training failed: ${job.stderr}`]);
          setTrainingRunning(false);
        }
      );
    } catch (err) {
      setLogs((prev) => [...prev, `Could not reach server: ${err.message}`]);
      setTrainingRunning(false);
    }
  };

  // Render CM block
  const renderCM = (modelName) => {
      const mets = allMetrics?.[modelName];
      if (!mets) return null;
      const cm = mets.confusion_matrix;
      const tn = cm[0][0], fp = cm[0][1], fn = cm[1][0], tp = cm[1][1];
      
      return (
        <div className="mt-6">
            <h3 className="text-[13px] font-semibold tracking-[0.06em] uppercase text-slate-600 mb-1">Confusion Matrix: {modelName}</h3>
            <p className="text-[12px] text-slate-500 mb-6">
            Evaluating how the model balances false positives and false negatives on the test set.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-black/[0.02] p-4 rounded-lg flex-1 border-l-4 border-emerald-600">
                <div className="text-[11px] text-slate-500">True Positives</div>
                <div className="text-[24px] font-semibold text-emerald-600">{tp}</div>
                <div className="text-[11px] text-slate-400">Correctly flagged hotspot</div>
            </div>
            <div className="bg-black/[0.02] p-4 rounded-lg flex-1 border-l-4 border-amber-500">
                <div className="text-[11px] text-slate-500">False Positives</div>
                <div className="text-[24px] font-semibold text-amber-500">{fp}</div>
                <div className="text-[11px] text-slate-400">False alarm</div>
            </div>
            <div className="bg-black/[0.02] p-4 rounded-lg flex-1 border-l-4 border-red-600">
                <div className="text-[11px] text-slate-500">False Negatives</div>
                <div className="text-[24px] font-semibold text-red-600">{fn}</div>
                <div className="text-[11px] text-slate-400">Missed hotspot</div>
            </div>
            </div>
        </div>
      );
  };

  const renderFI = (modelName) => {
      const fi = featureImportances[modelName];
      if (!fi) return null; // loading or not fetched
      if (fi.length === 0) return (
          <div className="mt-6">
              <h3 className="text-[13px] font-semibold tracking-[0.06em] uppercase text-slate-600 mb-1">Model Explainability: {modelName}</h3>
              <p className="text-[12px] text-slate-500 mb-6">Feature importance is not available or not generated for this model (e.g., Ensemble).</p>
          </div>
      );

      const top10 = fi.slice(0, 10);
      const data = {
          labels: top10.map(d => d.feature),
          datasets: [{
              label: "Importance",
              data: top10.map(d => d.importance),
              backgroundColor: "rgba(17, 98, 240, 0.5)",
              borderColor: "rgba(17, 98, 240, 1)",
              borderWidth: 1
          }]
      };

      const typeLabel = modelName === "Logistic Regression" ? "Coefficient Magnitude" : "Feature Importance";

      return (
          <div className="mt-6">
              <h3 className="text-[13px] font-semibold tracking-[0.06em] uppercase text-slate-600 mb-1">Model Explainability: {modelName} ({typeLabel})</h3>
              <p className="text-[12px] text-slate-500 mb-6">Top 10 strongest signals.</p>
              <div className="h-[260px] sm:h-[300px]">
                <Bar 
                    data={data}
                    options={{
                        responsive: true,
                        maintainAspectRatio: false,
                        indexAxis: 'y',
                    }}
                />
              </div>
          </div>
      );
  };

  return (
    <div className="p-4 md:p-7">
      <div className="px-4 md:px-8 pt-6 md:pt-8 pb-5 md:pb-6 border-b border-black/10 flex flex-col md:flex-row md:items-end justify-between gap-4 md:gap-5 bg-white/40 backdrop-blur-md mb-6">
        <div>
          <div className="text-[11px] font-bold tracking-widest uppercase text-emerald-600 mb-2">Machine Learning Analytics</div>
          <h1 className="text-[21px] md:text-[26px] font-bold text-slate-800 tracking-tight leading-tight">Enterprise Model Comparison</h1>
          <p className="text-[13px] md:text-[13.5px] text-slate-600 mt-1.5 leading-relaxed">
            Train classifiers, automatically select the production model via enterprise tie-breakers, and explore deep analytics.
          </p>
        </div>
      </div>

      <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.04)] overflow-hidden shrink-0 mb-8">
        <div className="px-4 md:px-6 py-[18px] pb-4 border-b border-black/10 flex flex-wrap items-center justify-between gap-3 bg-black/[0.01]">
          <span className="text-[12px] md:text-[13px] font-semibold tracking-[0.06em] uppercase text-slate-600">Dataset</span>
          {datasetStatus ? (
            <div
              className={`text-[11px] font-bold tracking-wide uppercase px-2.5 py-1 rounded-full ${datasetStatus.dataset_exists ? "bg-emerald-600/10 text-emerald-600" : "bg-red-600/10 text-red-600"}`}
            >
              {datasetStatus.dataset_exists ? "Dataset loaded" : "No dataset"}
            </div>
          ) : (
            <div className="text-[11px] font-bold tracking-wide uppercase px-2.5 py-1 rounded-full bg-black/5 text-slate-500">
              Checking…
            </div>
          )}
        </div>
        <div className="p-4 md:p-6">
          <div className="flex items-center gap-4 flex-wrap">
            <div className="flex-1 min-w-[240px]">
              <div className="text-[13px] text-slate-600 leading-relaxed">
                {datasetStatus ? (
                  datasetStatus.dataset_exists ? (
                    <>
                      <strong className="text-slate-800">{datasetStatus.dataset_rows != null ? fmtNum(datasetStatus.dataset_rows) : "—"}</strong> rows · 
                      last modified {datasetStatus.dataset_modified || "—"} ·{" "}
                      {datasetStatus.pipeline_done ? <span className="text-emerald-600 font-medium">pipeline up to date</span> : <span className="text-amber-600 font-medium">pipeline not run</span>} ·{" "}
                      {datasetStatus.all_model_trained ? <span className="text-emerald-600 font-medium">models trained</span> : <span className="text-red-600 font-medium">models not trained</span>}
                    </>
                  ) : (
                    <>No dataset found. Upload a CSV to get started.</>
                  )
                ) : ("Loading dataset status…")}
              </div>
            </div>
            <label className={`inline-flex items-center justify-center gap-2 px-4 py-2 text-[13px] font-semibold rounded-lg bg-transparent border border-black/10 text-slate-600 hover:bg-black/5 hover:text-slate-800 transition-all ${datasetStatus?.job_running ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}>
              <Upload size={13} />
              Upload new dataset (.csv)
              <input type="file" accept=".csv" className="hidden" disabled={datasetStatus?.job_running} onChange={handleFileUpload} ref={fileInputRef} />
            </label>
          </div>
        </div>
      </div>

      <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.04)] overflow-hidden shrink-0 mb-8">
        <div className="px-4 md:px-6 py-[18px] pb-4 border-b border-black/10 flex flex-wrap items-center justify-between gap-3 bg-black/[0.01]">
          <span className="text-[12px] md:text-[13px] font-semibold tracking-[0.06em] uppercase text-slate-600">Training pipeline</span>
          <div className={`text-[11px] font-bold tracking-wide uppercase px-2.5 py-1 rounded-full ${trainingRunning || pipelineRunning ? "bg-amber-600/10 text-amber-600" : "bg-black/5 text-slate-500"}`}>
            {trainingRunning ? "Training…" : pipelineRunning ? "Pipeline running…" : "Idle"}
          </div>
        </div>
        <div className="p-4 md:p-6 bg-black/[0.015]">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="bg-white border border-black/10 rounded-xl p-5 flex flex-col h-full shadow-[0_2px_8px_rgba(0,0,0,0.02)]">
              <div className={`w-7 h-7 rounded-full font-bold text-[12px] flex items-center justify-center mb-4 transition-all ${datasetStatus?.pipeline_done && !pipelineRunning ? "bg-emerald-600 text-white shadow-[0_2px_10px_rgba(5,150,105,0.3)]" : pipelineRunning ? "bg-blue-600 text-white shadow-[0_2px_10px_rgba(37,99,235,0.3)]" : "bg-black/5 text-slate-500"}`}>
                {datasetStatus?.pipeline_done && !pipelineRunning ? <CheckCircle2 size={14} strokeWidth={3} /> : pipelineRunning ? <CircleDashed size={14} className="animate-spin" strokeWidth={3} /> : 1}
              </div>
              <div className="mb-5">
                <div className="font-bold text-[14px] text-slate-800 mb-1.5">Data pipeline — PDI scoring & enforcement schedule</div>
                <div className="text-[12.5px] text-slate-500 leading-relaxed">Cleans records · computes bias-corrected PDI per junction · builds weekly deployment schedule</div>
              </div>
              <div className="mt-auto pt-4 border-t border-black/5">
                <button className="inline-flex items-center justify-center gap-2 px-4 py-2 text-[13px] font-semibold rounded-lg bg-transparent border border-black/10 text-slate-600 hover:bg-black/5 hover:text-slate-800 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed" onClick={runPipeline} disabled={pipelineRunning || trainingRunning || !datasetStatus?.dataset_exists}>Run pipeline</button>
              </div>
            </div>

            <div className="bg-white border border-black/10 rounded-xl p-5 flex flex-col h-full shadow-[0_2px_8px_rgba(0,0,0,0.02)]">
              <div className={`w-7 h-7 rounded-full font-bold text-[12px] flex items-center justify-center mb-4 transition-all ${datasetStatus?.all_model_trained && !trainingRunning ? "bg-emerald-600 text-white shadow-[0_2px_10px_rgba(5,150,105,0.3)]" : trainingRunning ? "bg-blue-600 text-white shadow-[0_2px_10px_rgba(37,99,235,0.3)]" : "bg-black/5 text-slate-500"}`}>
                {datasetStatus?.all_model_trained && !trainingRunning ? <CheckCircle2 size={14} strokeWidth={3} /> : trainingRunning ? <CircleDashed size={14} className="animate-spin" strokeWidth={3} /> : 2}
              </div>
              <div className="mb-5">
                <div className="font-bold text-[14px] text-slate-800 mb-1.5">Train & Evaluate All Models</div>
                <div className="text-[12.5px] text-slate-500 leading-relaxed">Evaluates LR, XGBoost, CatBoost, and Ensemble simultaneously · Automatically selects the best production model</div>
              </div>
              <div className="mt-auto pt-4 border-t border-black/5">
                <button className="inline-flex items-center justify-center gap-2 px-4 py-2 text-[13px] font-semibold rounded-lg bg-amber-600 text-white shadow-[0_4px_10px_rgba(217,119,6,0.2)] hover:bg-amber-500 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed" onClick={runTrainingAll} disabled={pipelineRunning || trainingRunning || !datasetStatus?.dataset_exists || !datasetStatus?.pipeline_done}>Train Models</button>
              </div>
            </div>
          </div>

          {logs.length > 0 && (
            <div className="bg-slate-900 text-emerald-400 font-mono text-[11px] p-4 rounded-xl shadow-inner leading-relaxed whitespace-pre-wrap max-h-[150px] overflow-y-auto overflow-x-auto mt-5" ref={logRef}>
              {logs.map((l, i) => (
                <div key={i}>{l}</div>
              ))}
            </div>
          )}
        </div>
      </div>

      {productionModel && allMetrics && (
          <>
            {/* PRODUCTION MODEL HEADER */}
            <div className="bg-gradient-to-br from-white to-black/[0.02] border border-black/10 rounded-2xl p-4 md:p-6 mb-8 shadow-[0_8px_30px_rgba(0,0,0,0.04)]">
                <div className="flex items-center gap-3 mb-2">
                    <div className="bg-amber-500 text-white p-1.5 rounded-full flex shadow-[0_2px_8px_rgba(245,158,11,0.4)] shrink-0">
                        <Star size={18} fill="currentColor" />
                    </div>
                    <h2 className="m-0 text-[18px] md:text-[22px] font-bold text-slate-800 tracking-tight">Production Model: {productionModel.model}</h2>
                </div>
                <div className="text-[13px] md:text-[13.5px] text-slate-600 mb-6 italic pl-11">
                    {productionModel.selection_reason}
                </div>
                
                <div className="flex gap-6 md:gap-8 pl-0 sm:pl-11 flex-wrap">
                    <div>
                        <div className="text-[10px] font-bold tracking-widest uppercase text-slate-500 mb-1">Capabilities</div>
                        <div className="text-[13px] font-semibold text-emerald-600">✓ Probability Prediction Enabled</div>
                    </div>
                    <div>
                        <div className="text-[10px] font-bold tracking-widest uppercase text-slate-500 mb-1">Training Date</div>
                        <div className="text-[13px] font-medium text-slate-800">{productionModel.trained_at}</div>
                    </div>
                    <div>
                        <div className="text-[10px] font-bold tracking-widest uppercase text-slate-500 mb-1">Dataset Size</div>
                        <div className="text-[13px] font-medium text-slate-800 tabular-nums">{fmtNum(productionModel.dataset_rows)} rows</div>
                    </div>
                    <div>
                        <div className="text-[10px] font-bold tracking-widest uppercase text-slate-500 mb-1">Training Time</div>
                        <div className="text-[13px] font-medium text-slate-800 tabular-nums">{productionModel.training_time_sec}s</div>
                    </div>
                </div>
            </div>

            {/* COMPARISON TABLE */}
            <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.04)] overflow-hidden shrink-0 mb-8">
                <div className="px-4 md:px-6 py-[18px] pb-4 border-b border-black/10 flex flex-wrap items-center justify-between gap-3 bg-black/[0.01]">
                    <span className="text-[12px] md:text-[13px] font-semibold tracking-[0.06em] uppercase text-slate-600">Model Comparison</span>
                    <span className="text-[11.5px] text-slate-500">
                        Select a row to view specific metrics. Note: Accuracy is for display only.
                    </span>
                </div>
                <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-[13px] min-w-[720px]">
                        <thead>
                            <tr>
                                <th className="text-left px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]">Rank</th>
                                <th className="text-left px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]">Model</th>
                                <th className="text-right px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]">F1</th>
                                <th className="text-right px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]">Recall</th>
                                <th className="text-right px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]">Precision</th>
                                <th className="text-right px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]">AUC</th>
                                <th className="text-right px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]">Accuracy</th>
                                <th className="text-right px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]">CV F1</th>
                                <th className="text-right px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]">CV AUC</th>
                            </tr>
                        </thead>
                        <tbody>
                            {productionModel.ranking.map((rankObj) => {
                                const mName = rankObj.model;
                                const mData = allMetrics[mName];
                                const isSelected = selectedModel === mName;
                                const isProd = productionModel.model === mName;
                                
                                return (
                                    <tr 
                                        key={mName} 
                                        onClick={() => setSelectedModel(mName)}
                                        className={`border-b border-black/5 cursor-pointer transition-colors ${isSelected ? 'bg-black/[0.04]' : 'hover:bg-black/[0.02]'}`}
                                    >
                                        <td className="px-4 py-3 align-middle">
                                            {isProd ? <div className="inline-flex items-center gap-1.5 text-amber-600 font-bold"><Star size={14} fill="currentColor"/> 1</div> : <span className="text-slate-500 font-medium pl-1">{rankObj.rank}</span>}
                                        </td>
                                        <td className={`px-4 py-3 align-middle ${isProd ? 'font-bold text-slate-800' : 'font-medium text-slate-600'}`}>
                                            {mName}
                                        </td>
                                        <td className="text-right px-4 py-3 align-middle font-semibold tabular-nums text-slate-800">{mData.f1.toFixed(3)}</td>
                                        <td className="text-right px-4 py-3 align-middle tabular-nums text-slate-600">{mData.recall.toFixed(3)}</td>
                                        <td className="text-right px-4 py-3 align-middle tabular-nums text-slate-600">{mData.precision.toFixed(3)}</td>
                                        <td className="text-right px-4 py-3 align-middle tabular-nums text-slate-600">{mData.auc.toFixed(3)}</td>
                                        <td className="text-right px-4 py-3 align-middle tabular-nums text-slate-400">{mData.accuracy.toFixed(3)}</td>
                                        <td className="text-right px-4 py-3 align-middle tabular-nums text-slate-500">{mData.cv_f1.toFixed(3)}</td>
                                        <td className="text-right px-4 py-3 align-middle tabular-nums text-slate-500">{mData.cv_auc.toFixed(3)}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </div>

            <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.04)] overflow-hidden shrink-0 mb-8">
                <div className="px-4 md:px-6 py-[18px] pb-4 border-b border-black/10 flex items-center justify-between gap-3 bg-black/[0.01]">
                    <span className="text-[12px] md:text-[13px] font-semibold tracking-[0.06em] uppercase text-slate-600">Detailed Analytics: {selectedModel}</span>
                </div>
                <div className="p-4 md:p-6">
                    {renderCM(selectedModel)}
                    <hr className="border-t border-black/10 my-8"/>
                    {renderFI(selectedModel)}
                </div>
            </div>
          </>
      )}
    </div>
  );
};

export default Model;