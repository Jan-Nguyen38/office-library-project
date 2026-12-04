'use client';

import { Alert, Button } from 'antd';
import { GoogleOutlined } from '@ant-design/icons';
import styles from './login.module.css';

const ERRORS: Record<string, string> = {
  domain: 'Tài khoản này không được phép đăng nhập. Hãy dùng tài khoản Google của công ty.',
  disabled: 'Tài khoản của bạn đã bị vô hiệu hóa. Vui lòng liên hệ quản trị viên.',
  conflict: 'Email này đã gắn với một tài khoản khác. Vui lòng liên hệ quản trị viên.',
  state: 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng thử lại.',
  google: 'Không thể đăng nhập bằng Google lúc này. Vui lòng thử lại.',
};

export default function LoginPanel({ next, error }: { next: string; error?: string }) {
  const message = error ? ERRORS[error] ?? ERRORS.google : null;
  return (
    <main className={styles.page}>
      <section className={styles.card} aria-labelledby="login-title">
        <h1 id="login-title" className={styles.title}>Đăng nhập</h1>
        <p className={styles.lead}>Dùng tài khoản Google của công ty để mở thư viện mẫu và tài liệu của bạn.</p>
        {message && <Alert type="error" showIcon message={message} className={styles.alert} />}
        <Button
          type="primary"
          size="large"
          block
          icon={<GoogleOutlined />}
          href={`/api/auth/google?next=${encodeURIComponent(next)}`}
        >
          Đăng nhập bằng Google
        </Button>
        <p className={styles.note}>Ứng dụng không lưu mật khẩu. Quên mật khẩu? Hãy khôi phục tài khoản Google với bộ phận IT.</p>
      </section>
    </main>
  );
}
