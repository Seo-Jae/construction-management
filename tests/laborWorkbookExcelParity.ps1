param([string]$ReportPath)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$excel = $null
$book = $null
$report = $null
$file = Join-Path ([IO.Path]::GetTempPath()) ("labor-excel-parity-" + [guid]::NewGuid().ToString('N') + ".xlsx")

function Cell($address, $value) {
    $target = $script:sheet.Range($address)
    if ($value -is [string] -and $value.StartsWith('=')) {
        $target.Formula = $value
    } elseif ($value -is [string]) {
        $target.Value2 = $value
    } else {
        $target.Value2 = [double]$value
    }
}

function ReadCells($worksheet, $addresses) {
    $values = [ordered]@{}
    foreach ($address in $addresses) {
        $values[$address] = $worksheet.Range($address).Value2
    }
    return $values
}

function ReadColumns($worksheet, $row, $labels) {
    $values = [ordered]@{}
    $headers = $worksheet.UsedRange.Rows.Item(4).Value2
    for ($column = 1; $column -le $headers.GetLength(1); $column++) {
        $label = $headers[1,$column]
        if ($labels -contains $label) { $values[$label] = $worksheet.Cells.Item($row,$column).Value2 }
    }
    return $values
}

try {
    $excel = New-Object -ComObject Excel.Application
    $excel.Visible = $false
    $excel.DisplayAlerts = $false
    $book = $excel.Workbooks.Add()
    $sheet = $book.Worksheets.Item(1)
    $sheet.Name = 'Calculation'

    $sheet.Range('A1').NumberFormat = '@'
    Cell 'A1' '10'
    Cell 'A2' 2
    Cell 'A4' '=TRUE()'
    Cell 'B1' 'P01'
    Cell 'B2' 'P02'
    Cell 'B3' 'P01'
    Cell 'C1' 100
    Cell 'C2' 200
    Cell 'C3' 50
    Cell 'E1' '=SUM(A1:A4)'
    Cell 'E2' '=AVERAGE(A1:A4)'
    Cell 'E3' '=COUNT(A1:A4)'
    Cell 'E4' '=SUM(A1:A4,"9",TRUE)'
    Cell 'E5' '=IFERROR(1/0,42)'
    Cell 'E6' '=ROUND(-1.225,2)'
    Cell 'E7' '=SUMIF(B1:B3,"P01",C1:C3)'
    Cell 'E8' '=SUMIFS(C1:C3,B1:B3,"P01",C1:C3,">75")'
    Cell 'E9' '=COUNTIF(B1:B3,"P01")'
    Cell 'E10' '=INDEX(C1:C3,MATCH("P02",B1:B3,0))'
    Cell 'E11' '=VLOOKUP("P02",B1:C3,2,FALSE)'
    Cell 'E15' '=XLOOKUP("P03",B1:B3,C1:C3,9)'
    Cell 'E12' '=SUM(C:C)'
    Cell 'E13' '=$C1+C$2+$C$3'
    $sheet.Range('E13:E14').FillDown() | Out-Null
    $linked = $book.Worksheets.Add()
    $linked.Name = 'Linked'
    $linked.Range('A1').Formula = '=SUM(Calculation!C1:C3)'

    Cell 'G1' 1.25
    Cell 'H1' 40.1
    Cell 'I1' 50.2
    Cell 'J1' 10.1
    Cell 'K1' '=ROUND(G1*SUM(H1:J1),0)'
    Cell 'G2' 8.125
    Cell 'H2' 25000.125
    Cell 'I2' 1.625
    Cell 'J2' 2.1875
    Cell 'K2' 37000.25
    Cell 'L2' '=TRUNC(G2*H2,0)'
    Cell 'M2' '=H2*J2'
    Cell 'N2' '=SUM(I2:J2)'
    Cell 'O2' '=K2+M2'
    Cell 'P2' '=G2-N2'
    Cell 'Q2' '=L2-O2'
    Cell 'G3' 199.95
    Cell 'H3' 749.99
    Cell 'I3' '=TRUNC(G3*H3/100,0)*100'
    Cell 'J3' '=TRUNC(0.9999*1.0001,0)'
    Cell 'K3' '=TRUNC(0.29*100,0)'

    Cell 'G5' 205003
    Cell 'H5' 4.25
    Cell 'I5' 2.125
    Cell 'J5' 1.625
    Cell 'K5' '=SUM(H5:J5)'
    Cell 'L5' '=G5*K5'
    Cell 'M5' '=TRUNC(MAX(0,G5-150000)*K5*0.027,-1)'
    Cell 'N5' '=TRUNC(M5*0.1,-1)'
    Cell 'O5' '=IF(K5>=8,TRUNC(L5*0.045,-1),0)'
    Cell 'P5' '=IF(K5>=8,TRUNC(L5*0.0343,-1),0)'
    Cell 'Q5' '=TRUNC(P5*0.1152,-1)'
    Cell 'R5' '=TRUNC(L5*0.008,-1)'
    Cell 'S5' 1500
    Cell 'T5' 1000
    Cell 'U5' '=SUM(M5:T5)'
    Cell 'V5' '=L5-U5'
    Cell 'K6' '=DAY(EOMONTH(DATE(2025,2,1),0))'
    Cell 'L6' '=DAY(EOMONTH(DATE(2024,2,1),0))'
    Cell 'M6' '=DAY(EOMONTH(DATE(2025,4,1),0))'
    Cell 'N6' '=DAY(EOMONTH(DATE(2025,7,1),0))'
    Cell 'K7' '=SUM(0.5,0.5,0.25)'
    Cell 'L7' 1
    Cell 'M7' 1
    Cell 'N7' 2
    # Distinct count for two internal worker IDs across three deposit rows.
    Cell 'K8' '=SUMPRODUCT(1/COUNTIF(L7:N7,L7:N7))'

    Cell 'G10' 11
    Cell 'G11' 22
    Cell 'G13' 33
    Cell 'G14' 44
    Cell 'G16' 55
    $edges = @('G10','G11','G14','G15') | ForEach-Object { $sheet.Range($_).End(-4121).Address($false,$false) }
    $sheet.Range('H10:I10').Merge()
    $mergeAddress = $sheet.Range('I10').MergeArea.Address($false,$false)
    $sheet.Rows.Item(11).Hidden = $true
    $visibleAddress = $sheet.Range('G10:G14').SpecialCells(12).Address($false,$false)
    $sheet.Rows.Item(11).Hidden = $false
    $excel.CalculateFullRebuild()
    $results = [ordered]@{
        excelVersion = $excel.Version
        calculations = ReadCells $sheet @('E1','E2','E3','E4','E5','E6','E7','E8','E9','E10','E11','E12','E13','E14','E15')
        linked = $linked.Range('A1').Value2
        money = ReadCells $sheet @('K1','L2','M2','N2','O2','P2','Q2','I3','J3','K3')
        payroll = ReadCells $sheet @('K5','L5','M5','N5','O5','P5','Q5','R5','U5','V5','K6','L6','M6','N6','K7','K8')
        endDown = @($edges)
        merge = $mergeAddress
        visible = $visibleAddress
    }

    $sheet.Range('H10').Formula = '=G10*2'
    $sheet.Range('H10').Font.Bold = $true
    $sheet.Range('H10').NumberFormat = '#,##0.00'
    $sheet.Range('H10').AddComment('Parity note') | Out-Null
    $sheet.PageSetup.PrintArea = '$A$1:$I$20'
    $sheet.PageSetup.Orientation = 2
    $sheet.PageSetup.PaperSize = 8
    $sheet.HPageBreaks.Add($sheet.Range('A12')) | Out-Null
    $book.SaveAs($file,51)
    $book.Close($false)
    $book = $excel.Workbooks.Open($file,0,$true)
    $sheet = $book.Worksheets.Item('Calculation')
    $persisted = $sheet.Range('H10')
    $results.persistence = [ordered]@{
        formula = $persisted.Formula
        value = $persisted.Value2
        bold = $persisted.Font.Bold
        format = $persisted.NumberFormat
        note = $persisted.Comment.Text()
        merge = $persisted.MergeArea.Address($false,$false)
        printArea = $sheet.PageSetup.PrintArea
        paperSize = $sheet.PageSetup.PaperSize
        orientation = $sheet.PageSetup.Orientation
        breakRow = $sheet.HPageBreaks.Item(1).Location.Row
    }
    if ($ReportPath) {
        $report = $excel.Workbooks.Open((Resolve-Path -LiteralPath $ReportPath).Path,0,$true)
        $excel.CalculateFullRebuild()
        $payroll = $report.Worksheets.Item('2.일용노무비명세서')
        $ledger = $report.Worksheets.Item('1.내역서')
        $current = $ledger.Range('O5')
        $unmapped = $ledger.Range('N5')
        $progressStyles = [ordered]@{}
        foreach ($address in @('S6','T6','U6','U7')) {
            $cell = $ledger.Range($address)
            $displayed = $cell.DisplayFormat
            $progressStyles[$address] = [ordered]@{
                value = $cell.Value2
                fill = $displayed.Interior.Color
                font = $displayed.Font.Color
                baseFill = $cell.Interior.Color
            }
        }
        $payrollColumns = @('공수 합계','공제 내역','총액','소득세','주민세','국민연금','건강보험','장기요양','고용보험','공제합계','수령액')
        $results.report = [ordered]@{
            progressStyles = $progressStyles
            ledger = ReadColumns $ledger 5 @('노무비 예산','금회 금액','누계 수량','누계 금액','잔여 수량','잔여 금액')
            attendance = ReadColumns $payroll 2 @('1일','2일','3일','공수 합계')
            payroll = ReadColumns $payroll 5 $payrollColumns
            split = ReadCells ($report.Worksheets.Item('3.노임분할표')) @('I5','J5','K5','L5','M5','N5')
            aggregate = ReadCells $payroll @('B3','E3')
            current = [ordered]@{
                value=$current.Value2; formula=$current.Formula; numberFormat=$current.NumberFormat
                align=$current.HorizontalAlignment; bold=$current.Font.Bold; fill=$current.Interior.Color
                borderWeight=$current.Borders.Item(9).Weight; note=$current.Comment.Text()
            }
            unmapped = [ordered]@{
                value=$unmapped.Value2; isFormula=$unmapped.HasFormula
            }
        }
        $expense = $report.Worksheets.Item('노임분할표_경비')
        $amount = $expense.Range('H5')
        $amountBefore = $amount.Value2
        $amountFormula = $amount.Formula
        $extension = $report.Worksheets.Item('확장 셀')
        $results.report.extension = [ordered]@{
            originalAddress=$extension.Range('B5').Value2; entered=$extension.Range('C5').Value2
            formulaValue=$extension.Range('C6').Value2; text=$extension.Range('C7').Value2
            bold=$extension.Range('C7').Font.Bold; fill=$extension.Range('C7').Interior.Color
            error=$extension.Range('C8').Text; below=$extension.Range('C9').Value2
        }
        $contract = $report.Worksheets.Add()
        $contract.Name = 'ContractOracle'
        $ledger.Range('V5').Value2 = [double]25
        $contract.Range('A1').Formula = "=SUM('1.내역서'!V:V)+'1.내역서'!M5"
        $contractBefore = $contract.Range('A1').Value2
        $ledger.Range('M5').Value2 = [double]2.625
        $excel.CalculateFullRebuild()
        $results.report.extended = [ordered]@{
            value=$amountBefore; formula=$amountFormula; after=$amount.Value2
        }
        $results.report.contract = [ordered]@{value=$contractBefore; after=$contract.Range('A1').Value2}
        $extension.Range('C5').Value2 = [double]27
        $excel.CalculateFullRebuild()
        $results.report.extension.expenseAfterEditing = $amount.Value2
    }
    $results | ConvertTo-Json -Depth 6 -Compress
} finally {
    if ($report) { $report.Close($false) }
    if ($book) { $book.Close($false) }
    if ($excel) { $excel.Quit() }
    if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file }
}
