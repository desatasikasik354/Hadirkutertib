(() => {
 const $ = id => document.getElementById(id);
 let data = {events:null}; let searchTimer=null; let selectedPerson=null;
 const show = (message, ok=false) => { const el=$('status'); el.textContent=message; el.className='alert status '+(ok?'alert-success':'alert-danger'); el.style.display='block'; };
 const api = async (action,args=[]) => { const r=await fetch('/api/gas',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,args})}); const p=await r.json(); if(!r.ok||!p.ok) throw new Error(p.error||'Permintaan gagal.'); return p.result; };
 const reset = (el, label) => { el.innerHTML=''; el.add(new Option(label,'')); };
 function fillEvents(){
  const level=$('level').value, kind=$('kind').value; reset($('event'),'Pilih acara');
  if(!data.events||!level)return;
  const names=level==='Kelompok'?data.events.kelompok:(data.events.desaAcara[kind]?Object.keys(data.events.desaAcara[kind]):[]);
  names.forEach(n=>$('event').add(new Option(n,n)));
 }
 $('jamaah').addEventListener('change',()=>{selectedPerson=null;const opt=$('jamaah').selectedOptions[0];if(opt&&opt.value){selectedPerson={id:opt.value,nama:opt.dataset.nama||opt.textContent,kelompok:opt.dataset.kelompok||''};$('kelompok').value=selectedPerson.kelompok;if($('pengaju').value==='Peserta')$('namaPengaju').value=selectedPerson.nama;}else $('kelompok').value='';});
 $('jamaahSearch').addEventListener('input',()=>{clearTimeout(searchTimer);selectedPerson=null;$('kelompok').value='';reset($('jamaah'),'Pilih hasil pencarian');const q=$('jamaahSearch').value.trim();if(q.length<3)return;searchTimer=setTimeout(async()=>{try{const matches=await api('searchSdcJamaah',[{query:q}]);reset($('jamaah'),matches.length?'Pilih nama jamaah':'Tidak ada hasil yang cocok');matches.forEach(p=>{const o=new Option(p.nama+' — '+p.id,p.id);o.dataset.nama=p.nama;o.dataset.kelompok=p.kelompok;$('jamaah').add(o);});}catch(err){show(err.message);}},250);});
 $('level').addEventListener('change',()=>{const village=$('level').value==='Desa';$('kindWrap').hidden=!village;$('kind').required=village;reset($('kind'),'Pilih jenis kegiatan');if(village)data.events.desa.forEach(x=>$('kind').add(new Option(x,x)));fillEvents();});
 $('kind').addEventListener('change',fillEvents);
 $('pengaju').addEventListener('change',()=>{$('hubunganWrap').hidden=$('pengaju').value!=='Keluarga';$('hubungan').required=$('pengaju').value==='Keluarga';if($('pengaju').value==='Peserta'){$('namaPengaju').value=selectedPerson?.nama||'';}});
 $('jamaah').addEventListener('change',()=>{if($('pengaju').value==='Peserta')$('namaPengaju').value=selectedPerson?.nama||'';});
 const localToday=()=>{const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);}; $('tanggal').max=localToday();
 $('form').addEventListener('submit',async e=>{e.preventDefault();if(!$('form').reportValidity())return;const button=$('submit');button.disabled=true;button.textContent='MENGIRIM...';try{const result=await api('submitSdcRequest',[{idJamaah:selectedPerson?.id||'',tanggal:$('tanggal').value,alasan:$('alasan').value,jenisPengaju:$('pengaju').value,namaPengaju:$('namaPengaju').value,hubunganPengaju:$('hubungan').value, keterangan:$('keterangan').value,tingkatKegiatan:$('level').value,jenisKegiatan:$('level').value==='Desa'?$('kind').value:'',namaAcara:$('event').value}]);show(result.message+' Nomor pengajuan: '+result.requestId,true);$('form').reset();$('kelompok').value='';$('kindWrap').hidden=true;reset($('kind'),'Pilih jenis kegiatan');reset($('event'),'Pilih acara');$('tanggal').max=localToday();}catch(err){show(err.message);}finally{button.disabled=false;button.textContent='KIRIM PENGAJUAN';}});
 api('getSdcFormOptions').then(result=>{data=result;$('submit').disabled=false;}).catch(err=>{reset($('jamaah'),'Data tidak dapat dimuat');show('Form belum dapat digunakan: '+err.message);});
})();
