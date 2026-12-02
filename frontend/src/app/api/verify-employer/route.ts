import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

function getSupabase() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("SUPABASE_URL 또는 SUPABASE_SERVICE_ROLE_KEY가 누락되었습니다.");
  }
  return createClient(url, key);
}

// 인증된 매장 목록 또는 특정 지갑 인증 여부 조회
export async function GET(req: NextRequest) {
  try {
    const supabase = getSupabase();
    const address = req.nextUrl.searchParams.get("address");

    if (address) {
      const { data } = await supabase
        .from("workchain_employers")
        .select("wallet_address, store_name, ceo_name, verified")
        .eq("wallet_address", address.toLowerCase())
        .maybeSingle();
      return NextResponse.json({ employer: data || null });
    }

    const { data } = await supabase
      .from("workchain_employers")
      .select("wallet_address, store_name, verified");
    return NextResponse.json({ employers: data || [] });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// 사업자 진위확인 및 지갑 매핑 저장
export async function POST(req: NextRequest) {
  try {
    const { walletAddress, bizNumber, startDate, ceoName, storeName } = await req.json();

    const cleanBiz = String(bizNumber || "").replace(/[^0-9]/g, "");
    const cleanDate = String(startDate || "").replace(/[^0-9]/g, "");
    if (!walletAddress || cleanBiz.length !== 10 || cleanDate.length !== 8 || !ceoName || !storeName) {
      return NextResponse.json(
        { error: "지갑 주소, 사업자번호(10자리), 개업일자(8자리), 대표자명, 상호명을 모두 입력하세요." },
        { status: 400 }
      );
    }

    const ntsKey = process.env.NTS_API_KEY;
    let mode = "demo";

    // 실제 국세청 API 키가 설정되어 있으면 진위확인 호출
    if (ntsKey) {
      const ntsRes = await fetch(
        `https://api.odcloud.kr/api/nts-businessman/v1/validate?serviceKey=${encodeURIComponent(ntsKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            businesses: [
              { b_no: cleanBiz, start_dt: cleanDate, p_nm: ceoName, b_nm: storeName },
            ],
          }),
        }
      );
      const ntsData = await ntsRes.json();
      const valid = ntsData?.data?.[0]?.valid;
      if (valid !== "01") {
        return NextResponse.json(
          { error: "국세청에 등록된 정상 사업자 정보와 일치하지 않습니다." },
          { status: 400 }
        );
      }
      mode = "nts_live";
    }

    const supabase = getSupabase();
    const { error } = await supabase.from("workchain_employers").upsert({
      wallet_address: walletAddress.toLowerCase(),
      biz_number: cleanBiz,
      ceo_name: ceoName,
      store_name: storeName,
      verified: true,
      verified_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);

    return NextResponse.json({
      success: true,
      mode,
      storeName,
      walletAddress: walletAddress.toLowerCase(),
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}