import { Alert, Box, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { normalizeExpenseItem } from '../utils/expenseApproval.js';
import { CATEGORY_LABELS, formatMoney, getFuelAmount, getItemTotalAmount, summarizeExpenses } from '../utils/expenseResolutionSummary.js';

export default function ExpenseApprovalSummary({ payload }) {
  const items = (payload.items || []).map(normalizeExpenseItem);
  const summary = summarizeExpenses(items);
  return <Box sx={{color:'#153957',fontSize:14}}>
    <Box sx={{display:'flex',gap:2,flexWrap:'wrap',alignItems:'center',bgcolor:'#eff5fa',p:1.5,mb:1}}>
      <span>청구일 {payload.claimDate}</span><span>영수자 {payload.claimantName}</span>
      <strong style={{marginLeft:'auto'}}>청구 합계 {formatMoney(payload.total)}원</strong>
    </Box>
    {summary.total !== payload.total && <Alert severity="warning">사용내역과 청구 합계가 일치하지 않습니다.</Alert>}
    <Box sx={{overflowX:'auto'}}>
      <Table size="small" aria-label="상신 당시 사용내역" sx={{minWidth:520,'& th':{bgcolor:'#f5f8fc',color:'#254d70',fontWeight:700},'& td, & th':{px:1,py:1,fontSize:13}}}>
        <TableHead><TableRow>
          <TableCell>사용일</TableCell><TableCell>항목</TableCell><TableCell>사용내역</TableCell><TableCell align="right">금액</TableCell>
        </TableRow></TableHead>
        <TableBody>{items.map(item => {
          const route = ['toll','fuel'].includes(item.category);
          const fuel = getFuelAmount(item);
          return <TableRow key={item.clientId}>
            <TableCell sx={{whiteSpace:'nowrap'}}>{item.expense_date}</TableCell>
            <TableCell>{CATEGORY_LABELS[item.category]}{fuel>0 && ' · 유류대'}</TableCell>
            <TableCell sx={{overflowWrap:'anywhere'}}>
              {route ? [item.origin+' → '+item.destination,item.description && item.description+' km',item.destination_time].filter(Boolean).join(' · ') : item.description}
              {fuel>0 && <Typography variant="body2">통행료 {formatMoney(item.amount)}원 · 유류대 {formatMoney(fuel)}원</Typography>}
            </TableCell>
            <TableCell align="right" sx={{whiteSpace:'nowrap'}}>{formatMoney(getItemTotalAmount(item))}원</TableCell>
          </TableRow>;
        })}</TableBody>
      </Table>
    </Box>
  </Box>;
}
