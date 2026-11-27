Option Explicit

Dim shell, files, folder, source, app, compiler, framework, result
Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")
folder = files.BuildPath(files.GetParentFolderName(WScript.ScriptFullName), "desktop")
source = files.BuildPath(folder, "Window.cs")
app = files.BuildPath(folder, "ShiftLedger.exe")

framework = shell.ExpandEnvironmentStrings("%SystemRoot%") & "\Microsoft.NET\Framework64\v4.0.30319"
compiler = files.BuildPath(framework, "csc.exe")
If Not files.FileExists(compiler) Then
  framework = shell.ExpandEnvironmentStrings("%SystemRoot%") & "\Microsoft.NET\Framework\v4.0.30319"
  compiler = files.BuildPath(framework, "csc.exe")
End If

If NeedsBuild(app, source) Then
  result = shell.Run(Quoted(compiler) & " /nologo /target:winexe /codepage:65001" & _
    " /out:" & Quoted(app) & _
    " /reference:System.Windows.Forms.dll /reference:System.Drawing.dll" & _
    " /reference:" & Quoted(files.BuildPath(folder, "Microsoft.Web.WebView2.Core.dll")) & _
    " /reference:" & Quoted(files.BuildPath(folder, "Microsoft.Web.WebView2.WinForms.dll")) & _
    " " & Quoted(source), 0, True)
  If result <> 0 Then
    MsgBox ChrW(&H65E0) & ChrW(&H6CD5) & ChrW(&H542F) & ChrW(&H52A8) & " (Build " & result & ")", 16
    WScript.Quit result
  End If
End If

shell.Run Quoted(app), 1, False

Function Quoted(value)
  Quoted = Chr(34) & value & Chr(34)
End Function

Function NeedsBuild(binary, code)
  If Not files.FileExists(binary) Then
    NeedsBuild = True
  Else
    NeedsBuild = files.GetFile(binary).DateLastModified < files.GetFile(code).DateLastModified
  End If
End Function
