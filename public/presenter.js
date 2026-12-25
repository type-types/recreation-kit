// 현재 문제와 정답은 운영진 전용 연결로 전달합니다.
export function presenter(game,toast){
  let socket,latest,retry,closed=false
  function connect(){
    if(closed||socket||!latest)return
    clearTimeout(retry)
    socket=new WebSocket(location.origin.replace(/^http/,'ws')+'/ws/presenter')
    socket.onopen=()=>socket.send(latest)
    socket.onclose=({code})=>{
      socket=null
      if(closed)return
      if(code===4002)return toast('다른 진행 화면이 운영진 휴대폰과 연결되었습니다.')
      if(code===4003||code===1008){
        closed=true
        return toast('정답 연결이 종료되었습니다. 진행 화면을 다시 열어 주세요.')
      }
      retry=setTimeout(connect,1500)
    }
  }
  return {
    update(data){
      if(closed)return
      latest=JSON.stringify({game,...data})
      if(socket?.readyState===WebSocket.OPEN)socket.send(latest)
      else if(!socket)connect()
    },
    stop(){
      closed=true
      clearTimeout(retry)
      if(socket){
        socket.onclose=socket.onopen=null
        socket.close()
      }
    }
  }
}
