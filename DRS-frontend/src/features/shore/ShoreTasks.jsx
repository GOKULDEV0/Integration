import React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { defectApi } from '../../services/defectApi';
import { ArrowUpRight, CheckCircle, Eye, MessageSquare } from 'lucide-react';

const ShoreTasks = () => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  // 1. Fetch Real Tasks
  const { data: tasks = [], isLoading } = useQuery({
    queryKey: ['shore-tasks'],
    queryFn: defectApi.getMyTasks,
    refetchInterval: 30000
  });

  // 2. Complete Task Mutation
  const completeMutation = useMutation({
    mutationFn: defectApi.completeTask,
    onSuccess: () => {
      queryClient.invalidateQueries(['shore-tasks']);
    }
  });

  const handleComplete = (taskId) => {
    // Quick confirmation
    if (window.confirm("Mark this task as completed?")) {
      completeMutation.mutate(taskId);
    }
  };

  // 3. View Defect Logic
 const handleViewDefect = (defectId) => {
  navigate(`/shore/dashboard?highlightDefectId=${defectId}`);
};



  if (isLoading) return <div style={{ padding: '20px' }}>Loading Tasks...</div>;

  return (
    <div className="dashboard-container">
      <h1 className="page-title">My Pending Tasks</h1>

      <div className="task-list-container">
        {tasks.length === 0 ? (
          <div style={{ padding: '40px', textAlign: 'center', color: '#64748b', background: 'white', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
            <CheckCircle size={48} color="#10b981" style={{ marginBottom: '10px' }} />
            <h3>All Caught Up!</h3>
            <p>You have no pending tasks.</p>
          </div>
        ) : (
          tasks.map(task => (
            <div key={task.id} className="task-row" style={{ background: 'white', padding: '15px', borderRadius: '8px', marginBottom: '10px', display: 'flex', alignItems: 'center', border: '1px solid #e2e8f0', gap: '15px' }}>

              {/* Task Details */}
              <div style={{ flex: 1 }}>
                <h4 style={{ margin: '0 0 5px 0', color: '#0f172a', fontSize: '15px' }}>{task.description}</h4>
                <div className="task-meta" style={{ display: 'flex', gap: '10px' }}>
                  <span className="meta-tag" style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: '#64748b', background: '#f1f5f9', padding: '2px 8px', borderRadius: '4px' }}>
                    <ArrowUpRight size={12} /> {new Date(task.created_at).toLocaleDateString()}
                  </span>
                  {task.defect_id && (
                    <span className="meta-tag" style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: '#3b82f6', background: '#eff6ff', padding: '2px 8px', borderRadius: '4px' }}>
                      <MessageSquare size={12} /> Linked Defect
                    </span>
                  )}
                </div>
              </div>

              {/* Actions */}
              <div style={{ display: 'flex', gap: '10px' }}>
                {/* VIEW DEFECT BUTTON */}
                {task.defect_id && (
                  <button
                    onClick={() => handleViewDefect(task.defect_id)}
                    className="btn-secondary"
                    style={{
                      padding: '6px 12px',
                      fontSize: '12px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px',
                      background: '#fff',
                      border: '1px solid #cbd5e1',
                      color: '#334155',
                      cursor: 'pointer',
                      borderRadius: '4px'
                    }}
                    title="View Defect Conversation"
                  >
                    <Eye size={14} /> View Context
                  </button>
                )}

                {/* MARK DONE BUTTON */}
                <button
                  onClick={() => handleComplete(task.id)}
                  style={{
                    background: '#ecfdf5',
                    border: '1px solid #10b981',
                    color: '#10b981',
                    padding: '6px 12px',
                    borderRadius: '4px',
                    cursor: 'pointer',
                    fontSize: '12px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '5px'
                  }}
                  disabled={completeMutation.isPending}
                >
                  <CheckCircle size={14} /> Mark Done
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default ShoreTasks;