import { fal } from "@fal-ai/client";

const IMAGE_MODEL = "fal-ai/nano-banana-2/edit";
const VIDEO_MODEL = "fal-ai/kling-video/v3/standard/image-to-video";
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});
const clean = (value, max = 1200) => String(value || "").trim().slice(0, max);

export default async (request) => {
  if (request.method !== "POST") return json({ error: "طريقة الطلب غير مدعومة." }, 405);
  if (!process.env.FAL_KEY) return json({ error: "مفتاح FAL_KEY غير مضبوط في إعدادات Netlify." }, 503);

  fal.config({ credentials: process.env.FAL_KEY });

  try {
    const form = await request.formData();
    const action = clean(form.get("action"), 40);

    if (action === "start") {
      const file = form.get("image");
      if (!file || typeof file.arrayBuffer !== "function") return json({ error: "لم يتم استلام صورة." }, 400);
      if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) return json({ error: "نوع الصورة غير مدعوم." }, 400);
      if (file.size > 4 * 1024 * 1024) return json({ error: "حجم الصورة يجب ألا يتجاوز 4 ميجابايت." }, 413);

      const style = clean(form.get("style"), 100);
      const aspect = clean(form.get("ratio"), 10);
      const prompt = `حوّل الرسم اليدوي المرفق إلى صورة فوتوغرافية واقعية جداً بأسلوب ${style || "واقعي جداً"}. حافظ بدقة شديدة على التكوين الأصلي ومواقع العناصر والشخصيات والنسب والوضعيات والملامح الأساسية والأشياء الموجودة في الرسم. لا تضف عناصر رئيسية جديدة ولا تحذف أي عنصر مرسوم. أضف خامات وإضاءة وظلال وتفاصيل واقعية طبيعية، واجعل النتيجة تبدو كصورة حقيقية عالية الجودة. أبعاد الصورة المطلوبة ${aspect || "16:9"}.`;
      const imageUrl = await fal.storage.upload(file);
      const submitted = await fal.queue.submit(IMAGE_MODEL, {
        input: {
          prompt,
          image_urls: [imageUrl],
          aspect_ratio: ["16:9", "9:16", "1:1"].includes(aspect) ? aspect : "auto",
          resolution: "1K",
          output_format: "png",
          num_images: 1,
          limit_generations: true
        }
      });
      return json({ imageRequestId: submitted.request_id });
    }

    if (action === "image-status") {
      const requestId = clean(form.get("requestId"), 100);
      if (!requestId) return json({ error: "معرّف الطلب غير موجود." }, 400);
      const state = await fal.queue.status(IMAGE_MODEL, { requestId });
      if (state.status === "COMPLETED") {
        const result = await fal.queue.result(IMAGE_MODEL, { requestId });
        const imageUrl = result?.data?.images?.[0]?.url;
        if (!imageUrl) return json({ error: "اكتمل الطلب دون إرجاع صورة." }, 502);
        return json({ status: "COMPLETED", imageUrl });
      }
      if (state.status === "FAILED") return json({ status: "FAILED" });
      return json({ status: state.status || "IN_PROGRESS" });
    }

    if (action === "start-video") {
      const imageUrl = clean(form.get("imageUrl"), 2000);
      if (!/^https:\/\/[^\s]+$/i.test(imageUrl)) return json({ error: "رابط الصورة غير صالح." }, 400);
      const motion = clean(form.get("motion"), 900);
      const durationRaw = clean(form.get("duration"), 2);
      const duration = ["5", "8", "10"].includes(durationRaw) ? durationRaw : "5";
      const ratio = clean(form.get("ratio"), 10);
      const framing = ratio === "9:16" ? "vertical 9:16" : ratio === "1:1" ? "square 1:1" : "horizontal 16:9";
      const prompt = `Animate this exact image into a coherent, realistic video. Preserve the identity, design, proportions, colors, layout and all important details of the source image. Motion direction: ${motion || "subtle natural movement appropriate to the subjects in the image, with a gentle cinematic camera movement"}. Use ${framing} framing. Smooth natural motion, stable geometry, no sudden scene changes, no text, no logos.`;
      const submitted = await fal.queue.submit(VIDEO_MODEL, {
        input: {
          prompt,
          start_image_url: imageUrl,
          duration,
          generate_audio: false
        }
      });
      return json({ videoRequestId: submitted.request_id });
    }

    if (action === "video-status") {
      const requestId = clean(form.get("requestId"), 100);
      if (!requestId) return json({ error: "معرّف الفيديو غير موجود." }, 400);
      const state = await fal.queue.status(VIDEO_MODEL, { requestId });
      if (state.status === "COMPLETED") {
        const result = await fal.queue.result(VIDEO_MODEL, { requestId });
        const videoUrl = result?.data?.video?.url;
        if (!videoUrl) return json({ error: "اكتمل الطلب دون إرجاع فيديو." }, 502);
        return json({ status: "COMPLETED", videoUrl });
      }
      if (state.status === "FAILED") return json({ status: "FAILED" });
      return json({ status: state.status || "IN_PROGRESS" });
    }

    return json({ error: "الإجراء المطلوب غير معروف." }, 400);
  } catch (error) {
    console.error("AI studio function error:", error);
    return json({ error: "حدث خطأ أثناء الاتصال بخدمة الذكاء الاصطناعي. راجع سجلات Netlify ومفتاح الخدمة." }, 500);
  }
};
