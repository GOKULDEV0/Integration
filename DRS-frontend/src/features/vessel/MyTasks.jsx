import React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { defectApi } from '../../services/defectApi';
import { ArrowUpRight, CheckCircle, Eye, MessageSquare } from 'lucide-react';

const MyTasks = () => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  // Fetch Tasks
  const { data: tasks = [], isLoading } = useQuery({
    queryKey: ['my-tasks'],
    queryFn: defectApi.getMyTasks,
    refetchInterval: 30000 
  });

  // Complete Task
  const completeMutation = useMutation({
    mutationFn: defectApi.completeTask,
    onSuccess: () => queryClient.invalidateQueries(['my-tasks'])
  });

  const handleComplete = (taskId) => {
    if(window.confirm("Mark this task as completed?")) {
      completeMutation.mutate(taskId);
    }
  };

  // ✅ ENHANCED VIEW DEFECT HANDLER
  // Navigates to dashboard with query params for yellow highlighting
  const handleViewDefect = (defectId) => {
    console.log('🔍 Viewing defect from task:', defectId);
    navigate(`/vessel/dashboard?highlightDefectId=${defectId}`);
  };

  if (isLoading) return <div style={{padding:'20px'}}>Loading Tasks...</div>;

  return (
    <div className="dashboard-container">
       <h1 className="page-title">My Pending Tasks</h1>
       
       <div className="task-list-container">
          {tasks.length === 0 ? (
             <div style={{padding:'40px', textAlign:'center', color:'#64748b', background:'white', borderRadius:'8px', border: '1px solid #e2e8f0'}}>
                <CheckCircle size={48} color="#10b981" style={{marginBottom:'10px'}}/>
                <h3>All Caught Up!</h3>
                <p>You have no pending tasks.</p>
             </div>
          ) : (
            tasks.map(task => (
               <div 
                 key={task.id} 
                 className="task-row" 
                 style={{
                   background: 'white', 
                   padding: '15px', 
                   borderRadius: '8px', 
                   marginBottom: '10px', 
                   display: 'flex', 
                   alignItems: 'center', 
                   border: '1px solid #e2e8f0', 
                   gap:'15px',
                   transition: 'all 0.2s ease',
                   boxShadow: '0 1px 2px rgba(0,0,0,0.05)'
                 }}
                 onMouseEnter={(e) => {
                   e.currentTarget.style.boxShadow = '0 4px 6px rgba(0,0,0,0.1)';
                   e.currentTarget.style.borderColor = '#cbd5e1';
                 }}
                 onMouseLeave={(e) => {
                   e.currentTarget.style.boxShadow = '0 1px 2px rgba(0,0,0,0.05)';
                   e.currentTarget.style.borderColor = '#e2e8f0';
                 }}
               >
                  
                  <div style={{flex: 1}}>
                     <h4 style={{margin: '0 0 5px 0', color: '#0f172a', fontSize: '15px', fontWeight: '600'}}>
                       {task.description}
                     </h4>
                     <div className="task-meta" style={{display: 'flex', gap: '10px', flexWrap: 'wrap'}}>
                        <span 
                          className="meta-tag" 
                          style={{
                            display: 'flex', 
                            alignItems: 'center', 
                            gap: '4px', 
                            fontSize: '11px', 
                            color: '#64748b', 
                            background: '#f1f5f9', 
                            padding: '2px 8px', 
                            borderRadius: '4px'
                          }}
                        >
                          <ArrowUpRight size={12}/> {new Date(task.created_at).toLocaleDateString()}
                        </span>
                        {task.defect_id && (
                           <span 
                             className="meta-tag" 
                             style={{
                               display: 'flex', 
                               alignItems: 'center', 
                               gap: '4px', 
                               fontSize: '11px', 
                               color: '#3b82f6', 
                               background: '#eff6ff', 
                               padding: '2px 8px', 
                               borderRadius: '4px'
                             }}
                           >
                            <MessageSquare size={12}/> Linked Defect
                          </span>
                        )}
                     </div>
                  </div>

                  <div style={{display:'flex', gap:'10px'}}>
                     {/* VIEW CONTEXT BUTTON */}
                     {task.defect_id && (
                       <button 
                         onClick={() => handleViewDefect(task.defect_id)}
                         style={{
                           background: 'white', 
                           border: '1px solid #cbd5e1', 
                           color: '#334155',
                           padding: '6px 12px', 
                           borderRadius: '4px', 
                           cursor: 'pointer', 
                           fontSize: '12px',
                           fontWeight: '500',
                           display: 'flex',
                           alignItems: 'center',
                           gap: '5px',
                           transition: 'all 0.2s ease'
                         }}
                         onMouseEnter={(e) => {
                           e.currentTarget.style.background = '#f8fafc';
                           e.currentTarget.style.borderColor = '#94a3b8';
                         }}
                         onMouseLeave={(e) => {
                           e.currentTarget.style.background = 'white';
                           e.currentTarget.style.borderColor = '#cbd5e1';
                         }}
                       >
                          <Eye size={14}/> View Context
                       </button>
                     )}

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
                         fontWeight: '600',
                         display: 'flex',
                         alignItems: 'center',
                         gap: '5px',
                         transition: 'all 0.2s ease'
                       }}
                       disabled={completeMutation.isPending}
                       onMouseEnter={(e) => {
                         if (!completeMutation.isPending) {
                           e.currentTarget.style.background = '#d1fae5';
                         }
                       }}
                       onMouseLeave={(e) => {
                         e.currentTarget.style.background = '#ecfdf5';
                       }}
                     >
                        <CheckCircle size={14}/> {completeMutation.isPending ? 'Marking...' : 'Mark Done'}
                     </button>
                  </div>
               </div>
            ))
          )}
       </div>
    </div>
  );
};

export default MyTasks;