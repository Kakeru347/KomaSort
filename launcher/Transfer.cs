using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
public static class Transfer {
 public static void RetryOrThrow(Exception ex,int attempt,CancellationToken user) {
  user.ThrowIfCancellationRequested();
  if(ex is InvalidDataException)throw ex;
  if(ex is OperationCanceledException)ex=new TimeoutException("応答の制限時間を超えました。",ex);
  if(attempt>=3 && ex is TimeoutException)throw new TimeoutException("時間切れ（最大3試行）。閉じて再実行し、改めて同意してください。",ex);
  if(attempt>=3)throw new IOException("取得失敗（最大3試行）: "+ex.Message,ex);
  if(!(ex is IOException || ex is TimeoutException || ex is System.Net.Http.HttpRequestException))throw ex;
 }
 // No injectable network endpoint is exposed by the distribution.

 public const int BodyIdleMilliseconds=45000;
 public static Task<long> CopyBody(Stream input,Stream output,long expected,Action abort,CancellationToken user,Action<long> progress) {
  return Copy(input,output,expected,abort,user,BodyIdleMilliseconds,progress);
 }
 public static async Task<long> Copy(Stream input,Stream output,long expected,Action abort,CancellationToken user,int idleMs,Action<long> progress) {
  long total=0;var buffer=new byte[65536];
  while(true) {
   user.ThrowIfCancellationRequested();
   using(var signal=new CancellationTokenSource()) {
    var cancelled=new TaskCompletionSource<bool>();
    using(user.Register(()=>cancelled.TrySetResult(true))) {
     var read=input.ReadAsync(buffer,0,buffer.Length,CancellationToken.None);
     var idle=Task.Delay(idleMs,signal.Token);
     Task winner; try {winner=await Task.WhenAny(read,cancelled.Task,idle);} finally {signal.Cancel();}
     if(winner!=read) {
      abort();
      read.ContinueWith(t=>{var ignored=t.Exception;},TaskContinuationOptions.OnlyOnFaulted);
      user.ThrowIfCancellationRequested();
      throw new TimeoutException("受信が停止したため時間切れになりました。");
     }
     int n=await read;if(n==0){if(total!=expected)throw new EndOfStreamException("受信不足: "+total+" / "+expected);return total;}
     total+=n;if(total>expected)throw new InvalidDataException("取得容量上限を超えました。");
     await output.WriteAsync(buffer,0,n,user);progress(total);
    }
   }
  }
 }
}
